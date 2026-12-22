//! Session-only confirmation for native saves.
use super::{EditorState, PlatformIo, egui};
use nvwa_core::SceneDocument;

#[derive(Clone)]
struct SaveBinding {
    identity: (u64, u64),
    work_json: String,
    path: String,
    target: String,
    save_as: bool,
    destination: String,
    preview: Option<SceneDocument>,
}
impl SaveBinding {
    fn current(
        editor: &EditorState,
        path: &str,
        target: &str,
        save_as: bool,
    ) -> Result<Self, String> {
        Ok(Self {
            identity: editor.file_context_identity(),
            work_json: editor
                .document()
                .ok_or("No document is open")?
                .to_json()
                .map_err(|error| error.to_string())?,
            path: path.into(),
            target: target.into(),
            save_as,
            destination: native_destination(target),
            preview: editor.preview.clone(),
        })
    }

    fn matches(&self, editor: &EditorState, path: &str) -> bool {
        self.preview == editor.preview
            && self.identity == editor.file_context_identity()
            && self.path == path
            && self.destination == native_destination(&self.target)
            && editor
                .document()
                .and_then(|doc| doc.to_json().ok())
                .as_ref()
                == Some(&self.work_json)
    }
}

fn native_destination(path: &str) -> String {
    std::path::absolute(path)
        .unwrap_or_else(|_| path.into())
        .display()
        .to_string()
}

#[cfg(any(target_os = "macos", all(test, not(target_arch = "wasm32"))))]
fn resolved_destination(path: &str) -> Result<std::path::PathBuf, String> {
    use std::{fs, io::ErrorKind, path::Path};
    let path = std::path::absolute(path).map_err(|error| error.to_string())?;
    match fs::symlink_metadata(&path) {
        Ok(_) => fs::canonicalize(&path).map_err(|error| error.to_string()),
        Err(error) if error.kind() == ErrorKind::NotFound => {
            let name = path.file_name().ok_or("Save As requires a file name")?;
            let parent = path.parent().unwrap_or(Path::new("."));
            Ok(fs::canonicalize(parent)
                .map_err(|error| error.to_string())?
                .join(name))
        }
        Err(error) => Err(error.to_string()),
    }
}

struct PendingNew {
    generation: u64,
    candidate: SceneDocument,
}

#[derive(Default)]
pub(super) struct FirstSave {
    observed_generation: Option<u64>,
    pending_new: Option<PendingNew>,
    required_generation: Option<u64>,
    confirmation: Option<SaveBinding>,
    saving: Option<SaveBinding>,
    #[cfg(not(target_arch = "wasm32"))]
    active_path: Option<(u64, String)>,
}

#[derive(Clone, Copy, Default)]
pub(super) enum ConfirmationIntent {
    #[default]
    None,
    Cancel,
    Save,
}

impl FirstSave {
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn adopt_path(&mut self, editor: &EditorState, path: &str) {
        self.active_path = Some((editor.file_context_identity().0, native_destination(path)));
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn active_path(&self, editor: &EditorState) -> Option<&str> {
        self.active_path
            .as_ref()
            .filter(|(generation, _)| *generation == editor.file_context_identity().0)
            .map(|(_, path)| path.as_str())
    }

    pub(super) fn sync(&mut self, editor: &EditorState, path: &str) {
        let generation = editor.file_context_identity().0;
        if self
            .observed_generation
            .is_some_and(|previous| previous != generation)
        {
            // A pending New may have published and then been edited before the
            // next UI pass. Protect that new generation even if bytes changed.
            self.required_generation = self.pending_new.take().map(|_| generation);
            self.confirmation = None;
        }
        self.observed_generation = Some(generation);
        if self.pending_new.as_ref().is_some_and(|pending| {
            pending.generation != generation
                || editor.pending_open.as_ref() != Some(&pending.candidate)
        }) {
            // Rejection/cancellation retains the current Work's file context.
            self.pending_new = None;
        }
        if self
            .confirmation
            .as_ref()
            .is_some_and(|binding| !binding.matches(editor, path))
        {
            self.confirmation = None;
        }
    }

    pub(super) fn request_new(
        &mut self,
        editor: &mut EditorState,
        path: &str,
        candidate: SceneDocument,
    ) -> Result<(), String> {
        self.sync(editor, path);
        self.confirmation = None;
        let generation = editor.file_context_identity().0;
        editor.request_open(candidate.clone())?;
        self.pending_new = Some(PendingNew {
            generation,
            candidate,
        });
        self.sync(editor, path);
        Ok(())
    }

    pub(super) fn confirmation_open(&self) -> bool {
        self.confirmation.is_some()
    }

    pub(super) fn dismiss(&mut self) {
        self.confirmation = None;
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn accepted_open(&mut self) {
        self.pending_new = None;
    }

    pub(super) fn request_save(
        &mut self,
        editor: &EditorState,
        path: &str,
        io: &mut PlatformIo,
    ) -> Result<(), String> {
        self.request_save_to(editor, path, path, false, io)
    }

    #[cfg(any(target_os = "macos", all(test, not(target_arch = "wasm32"))))]
    pub(super) fn request_save_as(
        &mut self,
        editor: &EditorState,
        path: &str,
        target: &str,
        io: &mut PlatformIo,
    ) -> Result<(), String> {
        self.request_save_to(editor, path, target, true, io)
    }

    fn request_save_to(
        &mut self,
        editor: &EditorState,
        path: &str,
        target: &str,
        save_as: bool,
        io: &mut PlatformIo,
    ) -> Result<(), String> {
        self.sync(editor, path);
        if io.busy() {
            return Err("A file operation is already pending".into());
        }
        let binding = SaveBinding::current(editor, path, target, save_as)?;
        #[cfg(any(target_os = "macos", all(test, not(target_arch = "wasm32"))))]
        self.check_save_as(editor, &binding)?;
        #[cfg(not(target_arch = "wasm32"))]
        {
            let first_save = self.required_generation == Some(binding.identity.0);
            let other_existing = if self.active_path(editor) == Some(binding.destination.as_str()) {
                false
            } else {
                match std::fs::symlink_metadata(&binding.destination) {
                    Ok(metadata) => !metadata.is_dir(),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
                    Err(error) => return Err(format!("Check save destination: {error}")),
                }
            };
            if first_save || other_existing {
                self.confirmation = Some(binding);
                return Ok(());
            }
        }
        self.save(binding, io)
    }

    #[cfg(any(target_os = "macos", all(test, not(target_arch = "wasm32"))))]
    fn check_save_as(&self, editor: &EditorState, binding: &SaveBinding) -> Result<(), String> {
        if binding.save_as {
            let current = self.active_path(editor).unwrap_or(&binding.path);
            let selected = resolved_destination(&binding.target)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if let (Ok(current), Ok(selected)) =
                    (std::fs::metadata(current), std::fs::metadata(&selected))
                    && current.dev() == selected.dev()
                    && current.ino() == selected.ino()
                {
                    return Err("Save As requires a different Work file".into());
                }
            }
            // An unassociated or missing legacy Work path need not exist.
            if native_destination(current) == binding.destination
                || resolved_destination(current).is_ok_and(|current| current == selected)
            {
                return Err("Save As requires a different Work file".into());
            }
        }
        Ok(())
    }

    pub(super) fn confirm(
        &mut self,
        editor: &EditorState,
        path: &str,
        io: &mut PlatformIo,
    ) -> Result<(), String> {
        self.sync(editor, path);
        let binding = self
            .confirmation
            .take()
            .ok_or("Work or destination changed; click Save again")?;
        #[cfg(any(target_os = "macos", all(test, not(target_arch = "wasm32"))))]
        self.check_save_as(editor, &binding)?;
        self.save(binding, io)
    }

    fn save(&mut self, binding: SaveBinding, io: &mut PlatformIo) -> Result<(), String> {
        io.request_save(binding.work_json.clone(), &binding.target)?;
        self.saving = Some(binding);
        Ok(())
    }

    /// Only this exact Work/path's own native completion consumes protection.
    /// A stale completion must not announce success for a different Work.
    pub(super) fn saved(
        &mut self,
        editor: &EditorState,
        path: &mut String,
        destination: &str,
    ) -> bool {
        self.sync(editor, path);
        let Some(binding) = self.saving.take() else {
            return true; // Existing platform callers can also emit save notices.
        };
        if !binding.matches(editor, path) || binding.destination != destination {
            return false;
        }
        if self.required_generation == Some(binding.identity.0) {
            self.required_generation = None;
        }
        #[cfg(not(target_arch = "wasm32"))]
        self.adopt_path(editor, &binding.target);
        if binding.save_as {
            *path = binding.target;
        }
        true
    }

    pub(super) fn finish_other_io(&mut self) {
        self.saving = None;
    }

    pub(super) fn draw(&self, ctx: &egui::Context) -> ConfirmationIntent {
        let Some(binding) = &self.confirmation else {
            return ConfirmationIntent::None;
        };
        let mut intent = ConfirmationIntent::None;
        let response =
            egui::Modal::new(egui::Id::new("new_character_first_save")).show(ctx, |ui| {
                if ui.is_sizing_pass() {
                    ctx.request_discard("measure first Save confirmation before input");
                }
                ui.set_width(420.0_f32.min((ctx.viewport_rect().width() - 64.0).max(0.0)));
                if self.required_generation == Some(binding.identity.0) {
                    ui.heading("新人物首次保存 / First save for new character");
                } else {
                    ui.heading("替换现有文件 / Replace existing file");
                }
                ui.label("在此保存会替换该路径的现有文件。 / Saving here replaces any existing file:");
                egui::ScrollArea::vertical()
                    .max_height(120.0)
                    .show(ui, |ui| {
                        ui.add(
                            egui::Label::new(&binding.destination)
                                .selectable(true)
                                .wrap(),
                        );
                    });
                if binding.save_as {
                    ui.label("保留旧作品：取消并选择其他文件。 / To keep the previous Work, cancel and choose a different file.");
                } else {
                    ui.label("保留旧作品：取消并修改顶部 Work 路径。 / To keep the previous Work, cancel and change the Work path above.");
                }
                ui.horizontal_wrapped(|ui| {
                    if ui.button("取消 / Cancel").clicked() {
                        intent = ConfirmationIntent::Cancel;
                    }
                    if ui
                        .button("确认保存并替换 / Save here and replace")
                        .clicked()
                    {
                        intent = ConfirmationIntent::Save;
                    }
                });
            });
        if response.should_close() {
            ConfirmationIntent::Cancel
        } else {
            intent
        }
    }
}

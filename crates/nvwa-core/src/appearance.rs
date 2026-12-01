//! Portable appearance selection and authentication for the fixed shipped set.
use crate::{B1AssetVersion, CharacterBackend, CoreError, Result, parse_json};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub const B1_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v1";
pub const B1_APPEARANCE_MANIFEST_SHA256: &str =
    "c3cf2b1040eed083fb1a328f0494b0c978cec42c71f3b7c826e14992f97cef04";
pub const B1_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v1/manifest.json");
pub const B1_APPEARANCE_MANIFEST_PATH: &str = "appearances/mpfb-b1-cc0-v1/manifest.json";
pub const B1_V2_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v2";
pub const B1_V2_APPEARANCE_MANIFEST_SHA256: &str =
    "f2fe77d8d78c4f38cc5570403754a7f3532fd66de28af786bc5e8dcb4f4106f7";
pub const B1_V2_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v2/manifest.json");
pub const B1_V2_APPEARANCE_MANIFEST_PATH: &str = "appearances/mpfb-b1-cc0-v2/manifest.json";

pub const B1_V2_SHORT01_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v2-short01-v1";
pub const B1_V2_SHORT01_APPEARANCE_MANIFEST_SHA256: &str =
    "8c2044ee524a700abd75479c457d2e269f7e280a67509749c9fd780794c6d49a";
pub const B1_V2_SHORT01_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/manifest.json");
pub const B1_V2_SHORT01_APPEARANCE_MANIFEST_PATH: &str =
    "appearances/mpfb-b1-cc0-v2-short01-v1/manifest.json";

pub const B1_V3_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v3";
pub const B1_V3_APPEARANCE_MANIFEST_SHA256: &str =
    "8baa9619ee4a55bab33f8fd89bdcd204ff14abc9bfedf9922ceae9e51b3a88e9";
pub const B1_V3_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v3/manifest.json");
pub const B1_V3_APPEARANCE_MANIFEST_PATH: &str = "appearances/mpfb-b1-cc0-v3/manifest.json";
pub const B1_V3_SHORT01_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v3-short01-v1";
pub const B1_V3_SHORT01_APPEARANCE_MANIFEST_SHA256: &str =
    "10b672c3cd15d1bbdbe97a3e75efe04bedb3d72bc864c0d05850bddae4c23b9e";
pub const B1_V3_SHORT01_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/manifest.json");
pub const B1_V3_SHORT01_APPEARANCE_MANIFEST_PATH: &str =
    "appearances/mpfb-b1-cc0-v3-short01-v1/manifest.json";

pub const B1_V4_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v4";
pub const B1_V4_APPEARANCE_MANIFEST_SHA256: &str =
    "0ef3fad3ff45a005f043bfa63568fb68771702e1a9bb7fdfed93a2bf4f8d8dfd";
pub const B1_V4_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v4/manifest.json");
pub const B1_V4_APPEARANCE_MANIFEST_PATH: &str = "appearances/mpfb-b1-cc0-v4/manifest.json";
pub const B1_V4_SHORT01_APPEARANCE_ID: &str = "mpfb-b1-cc0-appearance-v4-short01-v1";
pub const B1_V4_SHORT01_APPEARANCE_MANIFEST_SHA256: &str =
    "52802f2b99370f6056c7c77991bfbd4e12a84bdbcfe62774c3f88a2ba28937af";
pub const B1_V4_SHORT01_APPEARANCE_MANIFEST_BYTES: &[u8] =
    include_bytes!("../../../assets/appearances/mpfb-b1-cc0-v4-short01-v1/manifest.json");
pub const B1_V4_SHORT01_APPEARANCE_MANIFEST_PATH: &str =
    "appearances/mpfb-b1-cc0-v4-short01-v1/manifest.json";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum B1AppearanceSet {
    V1,
    V2,
    V2Short01,
    V3,
    V3Short01,
    V4,
    V4Short01,
}
impl B1AppearanceSet {
    /// None means that no appearance payload set has been admitted for this base.
    pub const fn for_base(base: B1AssetVersion) -> Option<Self> {
        match base {
            B1AssetVersion::V1 => Some(Self::V1),
            B1AssetVersion::V2 => Some(Self::V2),
            B1AssetVersion::V3 => Some(Self::V3),
            B1AssetVersion::V4 => Some(Self::V4),
            B1AssetVersion::V5
            | B1AssetVersion::V6
            | B1AssetVersion::V7
            | B1AssetVersion::V8
            | B1AssetVersion::V9
            | B1AssetVersion::V10
            | B1AssetVersion::V11
            | B1AssetVersion::V12
            | B1AssetVersion::V13
            | B1AssetVersion::V14
            | B1AssetVersion::V15 => None,
        }
    }
    pub const fn base(self) -> B1AssetVersion {
        match self {
            Self::V1 => B1AssetVersion::V1,
            Self::V2 | Self::V2Short01 => B1AssetVersion::V2,
            Self::V3 | Self::V3Short01 => B1AssetVersion::V3,
            Self::V4 | Self::V4Short01 => B1AssetVersion::V4,
        }
    }
    fn has_colorable_irises(self) -> bool {
        matches!(self, Self::V4 | Self::V4Short01)
    }
    /// Iris color is admitted only on the lower-contour backend with this exact set.
    pub fn supports_iris_srgb(self, backend: &CharacterBackend) -> bool {
        self.has_colorable_irises() && is_v4_lower_contour(backend)
    }
    /// The standard lower-contour appearance has the fixed eyebrow001 fitting.
    pub fn supports_eyebrows(self, backend: &CharacterBackend) -> bool {
        self == Self::V4 && is_v4_lower_contour(backend)
    }
    pub const fn schema_version(self) -> u32 {
        match self {
            Self::V1 => 1,
            Self::V2 | Self::V2Short01 => 2,
            Self::V3 | Self::V3Short01 => 3,
            Self::V4 | Self::V4Short01 => 4,
        }
    }
    pub const fn asset_id(self) -> &'static str {
        match self {
            Self::V1 => B1_APPEARANCE_ID,
            Self::V2 => B1_V2_APPEARANCE_ID,
            Self::V2Short01 => B1_V2_SHORT01_APPEARANCE_ID,
            Self::V3 => B1_V3_APPEARANCE_ID,
            Self::V4 => B1_V4_APPEARANCE_ID,
            Self::V3Short01 => B1_V3_SHORT01_APPEARANCE_ID,
            Self::V4Short01 => B1_V4_SHORT01_APPEARANCE_ID,
        }
    }
    pub const fn manifest_path(self) -> &'static str {
        match self {
            Self::V1 => B1_APPEARANCE_MANIFEST_PATH,
            Self::V2 => B1_V2_APPEARANCE_MANIFEST_PATH,
            Self::V2Short01 => B1_V2_SHORT01_APPEARANCE_MANIFEST_PATH,
            Self::V3 => B1_V3_APPEARANCE_MANIFEST_PATH,
            Self::V4 => B1_V4_APPEARANCE_MANIFEST_PATH,
            Self::V3Short01 => B1_V3_SHORT01_APPEARANCE_MANIFEST_PATH,
            Self::V4Short01 => B1_V4_SHORT01_APPEARANCE_MANIFEST_PATH,
        }
    }
    pub const fn manifest_sha256(self) -> &'static str {
        match self {
            Self::V1 => B1_APPEARANCE_MANIFEST_SHA256,
            Self::V2 => B1_V2_APPEARANCE_MANIFEST_SHA256,
            Self::V2Short01 => B1_V2_SHORT01_APPEARANCE_MANIFEST_SHA256,
            Self::V3 => B1_V3_APPEARANCE_MANIFEST_SHA256,
            Self::V4 => B1_V4_APPEARANCE_MANIFEST_SHA256,
            Self::V3Short01 => B1_V3_SHORT01_APPEARANCE_MANIFEST_SHA256,
            Self::V4Short01 => B1_V4_SHORT01_APPEARANCE_MANIFEST_SHA256,
        }
    }
    pub const fn manifest_bytes(self) -> &'static [u8] {
        match self {
            Self::V1 => B1_APPEARANCE_MANIFEST_BYTES,
            Self::V2 => B1_V2_APPEARANCE_MANIFEST_BYTES,
            Self::V2Short01 => B1_V2_SHORT01_APPEARANCE_MANIFEST_BYTES,
            Self::V3 => B1_V3_APPEARANCE_MANIFEST_BYTES,
            Self::V4 => B1_V4_APPEARANCE_MANIFEST_BYTES,
            Self::V3Short01 => B1_V3_SHORT01_APPEARANCE_MANIFEST_BYTES,
            Self::V4Short01 => B1_V4_SHORT01_APPEARANCE_MANIFEST_BYTES,
        }
    }
}
fn is_v4_lower_contour(backend: &CharacterBackend) -> bool {
    matches!(backend, CharacterBackend::B1Cpu { schema_version: 5, asset_id }
        if asset_id == B1AssetVersion::V4.asset_id())
}

pub const B1_APPEARANCE_MAX_MANIFEST_BYTES: usize = 32 * 1024;
pub const B1_APPEARANCE_MAX_ASSET_BYTES: usize = 4 * 1024 * 1024;
pub const B1_APPEARANCE_MAX_TOTAL_ASSET_BYTES: usize = 8 * 1024 * 1024;

/// SHA-256 identity for caller-owned appearance descriptor and payload bytes.
pub fn appearance_sha256(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// Bilateral eyebrow001 controls, expressed as integer percentages (0..=100).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct B1Eyebrows {
    /// From the original fitted shape to the straight shape.
    pub shape: u8,
    /// From the original texture tone to cool gray.
    pub tone: u8,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CharacterAppearance {
    #[default]
    None,
    B1Cc0 {
        schema_version: u32,
        asset_set_id: String,
        asset_set_sha256: String,
        skin: bool,
        eyes: bool,
        hair: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        iris_srgb: Option<[u8; 3]>,
        #[serde(skip_serializing_if = "Option::is_none")]
        eyebrows: Option<B1Eyebrows>,
    },
}

fn present_iris_srgb<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<[u8; 3]>, D::Error> {
    <[u8; 3]>::deserialize(deserializer).map(Some)
}

// Require a JSON object. A derived struct decoder also accepts positional arrays.
fn present_eyebrows<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<B1Eyebrows>, D::Error> {
    struct Object;
    impl<'de> serde::de::Visitor<'de> for Object {
        type Value = B1Eyebrows;
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("an eyebrows object with shape and tone")
        }
        fn visit_map<A: serde::de::MapAccess<'de>>(
            self,
            map: A,
        ) -> std::result::Result<Self::Value, A::Error> {
            B1Eyebrows::deserialize(serde::de::value::MapAccessDeserializer::new(map))
        }
    }
    deserializer.deserialize_map(Object).map(Some)
}

impl<'de> Deserialize<'de> for CharacterAppearance {
    fn deserialize<D: serde::Deserializer<'de>>(
        deserializer: D,
    ) -> std::result::Result<Self, D::Error> {
        // The empty struct variant rejects extra fields on None. Typed fields
        // reject missing/null/duplicate values without a lossy Value map.
        #[derive(Deserialize)]
        #[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
        enum Wire {
            None {},
            B1Cc0 {
                schema_version: u32,
                asset_set_id: String,
                asset_set_sha256: String,
                skin: bool,
                eyes: bool,
                hair: bool,
                #[serde(default, deserialize_with = "present_iris_srgb")]
                iris_srgb: Option<[u8; 3]>,
                #[serde(default, deserialize_with = "present_eyebrows")]
                eyebrows: Option<B1Eyebrows>,
            },
        }
        let appearance = match Wire::deserialize(deserializer)? {
            Wire::None {} => Self::None,
            Wire::B1Cc0 {
                schema_version,
                asset_set_id,
                asset_set_sha256,
                skin,
                eyes,
                hair,
                iris_srgb,
                eyebrows,
            } => Self::B1Cc0 {
                schema_version,
                asset_set_id,
                asset_set_sha256,
                skin,
                eyes,
                hair,
                iris_srgb,
                eyebrows,
            },
        };
        appearance.validate().map_err(serde::de::Error::custom)?;
        Ok(appearance)
    }
}

impl CharacterAppearance {
    /// Construct a canonical independent selection; no selected roles is None.
    pub fn b1_cc0(skin: bool, eyes: bool, hair: bool) -> Self {
        if !(skin || eyes || hair) {
            return Self::None;
        }
        Self::B1Cc0 {
            schema_version: 1,
            asset_set_id: B1_APPEARANCE_ID.into(),
            asset_set_sha256: B1_APPEARANCE_MANIFEST_SHA256.into(),
            skin,
            eyes,
            hair,
            iris_srgb: None,
            eyebrows: None,
        }
    }

    pub fn b1_cc0_for(
        backend: &CharacterBackend,
        skin: bool,
        eyes: bool,
        hair: bool,
    ) -> Result<Self> {
        backend.validate()?;
        let base = backend.b1_asset_version().ok_or_else(|| {
            CoreError::new(
                "unsupported_character_operation",
                "B1 CC0 appearance requires the B1 character backend",
            )
        })?;
        if !skin && !eyes && !hair {
            return Ok(Self::None);
        }
        let set = B1AppearanceSet::for_base(base).ok_or_else(|| {
            CoreError::new(
                "unsupported_character_operation",
                "No appearance set admitted for this static body profile",
            )
        })?;
        Self::b1_cc0_for_set(backend, set, skin, eyes, hair)
    }

    /// Select an admitted set for its exact base; empty selections remain None.
    pub fn b1_cc0_for_set(
        backend: &CharacterBackend,
        set: B1AppearanceSet,
        skin: bool,
        eyes: bool,
        hair: bool,
    ) -> Result<Self> {
        Self::b1_cc0_for_set_with_eyebrows(backend, set, skin, eyes, hair, None)
    }

    pub fn b1_cc0_for_set_with_eyebrows(
        backend: &CharacterBackend,
        set: B1AppearanceSet,
        skin: bool,
        eyes: bool,
        hair: bool,
        eyebrows: Option<B1Eyebrows>,
    ) -> Result<Self> {
        backend.validate()?;
        if backend.b1_asset_version() != Some(set.base()) {
            return Err(CoreError::new(
                "unsupported_character_operation",
                "B1 CC0 appearance requires its exact versioned B1 base",
            ));
        }
        if !(skin || eyes || hair) && eyebrows.is_none() {
            return Ok(Self::None);
        }
        let appearance = Self::B1Cc0 {
            schema_version: set.schema_version(),
            asset_set_id: set.asset_id().into(),
            asset_set_sha256: set.manifest_sha256().into(),
            skin,
            eyes,
            hair,
            iris_srgb: None,
            eyebrows,
        };
        appearance.validate_for(backend)?;
        Ok(appearance)
    }

    pub fn b1_set(&self) -> Option<B1AppearanceSet> {
        match self {
            Self::B1Cc0 {
                schema_version: 1,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_APPEARANCE_ID
                && asset_set_sha256 == B1_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V1)
            }
            Self::B1Cc0 {
                schema_version: 2,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_V2_APPEARANCE_ID
                && asset_set_sha256 == B1_V2_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V2)
            }
            Self::B1Cc0 {
                schema_version: 2,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_V2_SHORT01_APPEARANCE_ID
                && asset_set_sha256 == B1_V2_SHORT01_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V2Short01)
            }
            Self::B1Cc0 {
                schema_version: 3,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_V3_APPEARANCE_ID
                && asset_set_sha256 == B1_V3_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V3)
            }
            Self::B1Cc0 {
                schema_version: 3,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_V3_SHORT01_APPEARANCE_ID
                && asset_set_sha256 == B1_V3_SHORT01_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V3Short01)
            }
            Self::B1Cc0 {
                schema_version: 4,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_V4_APPEARANCE_ID
                && asset_set_sha256 == B1_V4_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V4)
            }
            Self::B1Cc0 {
                schema_version: 4,
                asset_set_id,
                asset_set_sha256,
                ..
            } if asset_set_id == B1_V4_SHORT01_APPEARANCE_ID
                && asset_set_sha256 == B1_V4_SHORT01_APPEARANCE_MANIFEST_SHA256 =>
            {
                Some(B1AppearanceSet::V4Short01)
            }
            _ => None,
        }
    }

    pub fn b1_flags(&self) -> Option<(bool, bool, bool)> {
        match self {
            Self::None => None,
            Self::B1Cc0 {
                skin, eyes, hair, ..
            } => Some((*skin, *eyes, *hair)),
        }
    }

    pub fn iris_srgb(&self) -> Option<[u8; 3]> {
        match self {
            Self::None => None,
            Self::B1Cc0 { iris_srgb, .. } => *iris_srgb,
        }
    }

    pub fn eyebrows(&self) -> Option<B1Eyebrows> {
        match self {
            Self::None => None,
            Self::B1Cc0 { eyebrows, .. } => *eyebrows,
        }
    }

    pub(crate) fn validate(&self) -> Result<()> {
        if let Self::B1Cc0 {
            schema_version,
            skin,
            eyes,
            hair,
            ..
        } = self
        {
            if !matches!(*schema_version, 1..=4) {
                return Err(CoreError::new(
                    "unsupported_appearance_version",
                    "B1 CC0 appearance requires schema version 1, 2, 3 or 4",
                ));
            }
            let set = self.b1_set().ok_or_else(|| {
                CoreError::new(
                    "unsupported_appearance_asset",
                    "B1 CC0 appearance requires the exact shipped asset set and manifest hash",
                )
            })?;
            if self.iris_srgb().is_some() && !(*eyes && set.has_colorable_irises()) {
                return Err(CoreError::new(
                    "invalid_appearance",
                    "iris_srgb requires enabled eyes in the V4 short04 or short01 appearance set",
                ));
            }
            if let Some(brows) = self.eyebrows() {
                if set != B1AppearanceSet::V4 {
                    return Err(CoreError::new(
                        "invalid_appearance",
                        "eyebrows require the V4 short04 appearance set",
                    ));
                }
                if brows.shape > 100 || brows.tone > 100 {
                    return Err(CoreError::new(
                        "invalid_appearance",
                        "eyebrow shape and tone must each be an integer from 0 to 100",
                    ));
                }
            } else if !(*skin || *eyes || *hair) {
                return Err(CoreError::new(
                    "invalid_appearance",
                    "B1 CC0 requires at least one selected role; use none for no appearance",
                ));
            }
        }
        Ok(())
    }

    pub fn validate_for(&self, backend: &CharacterBackend) -> Result<()> {
        self.validate()?;
        if let Some(set) = self.b1_set() {
            backend.validate()?;
            if Some(set.base()) != backend.b1_asset_version() {
                return Err(CoreError::new(
                    "unsupported_character_operation",
                    "B1 CC0 appearance requires its exact versioned B1 base",
                ));
            }
            if self.eyebrows().is_some() && !set.supports_eyebrows(backend) {
                return Err(CoreError::new(
                    "unsupported_character_operation",
                    "eyebrows require the V4 lower-contour backend (schema 5)",
                ));
            }
            if self.iris_srgb().is_some() && !set.supports_iris_srgb(backend) {
                return Err(CoreError::new(
                    "unsupported_character_operation",
                    "iris_srgb requires the V4 lower-contour backend (schema 5)",
                ));
            }
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct B1AppearanceFile {
    pub bytes: usize,
    pub license: String,
    pub sha256: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct B1AppearanceManifest {
    pub format: String,
    pub schema_version: u32,
    pub asset_set_id: String,
    pub base_asset_id: String,
    pub base_manifest_sha256: String,
    pub material_policy: String,
    pub files: BTreeMap<String, B1AppearanceFile>,
}

impl B1AppearanceManifest {
    /// Authenticate immutable descriptor bytes before interpreting any path.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        Self::from_bytes_for(B1AppearanceSet::V1, bytes)
    }

    pub fn from_bytes_for(set: B1AppearanceSet, bytes: &[u8]) -> Result<Self> {
        if bytes.is_empty() {
            return Err(CoreError::new(
                "asset_missing",
                "B1 appearance manifest is empty or missing",
            ));
        }
        if bytes.len() > B1_APPEARANCE_MAX_MANIFEST_BYTES {
            return Err(CoreError::new(
                "invalid_asset",
                "B1 appearance manifest exceeds 32 KiB",
            ));
        }
        if appearance_sha256(bytes) != set.manifest_sha256() {
            return Err(CoreError::new(
                "asset_hash_mismatch",
                "B1 appearance manifest differs from the shipped descriptor",
            ));
        }
        let manifest = Self::decode(bytes)?;
        manifest.validate()?;
        Ok(manifest)
    }

    fn decode(bytes: &[u8]) -> Result<Self> {
        let text = std::str::from_utf8(bytes)
            .map_err(|e| CoreError::new("invalid_asset", e.to_string()))?;
        parse_json(text).map_err(|e| CoreError::new("invalid_asset", e.message))
    }

    /// Public fields cannot grant authority to replace paths, sizes or hashes.
    pub fn validate(&self) -> Result<()> {
        let set = match self.asset_set_id.as_str() {
            B1_APPEARANCE_ID => B1AppearanceSet::V1,
            B1_V2_APPEARANCE_ID => B1AppearanceSet::V2,
            B1_V2_SHORT01_APPEARANCE_ID => B1AppearanceSet::V2Short01,
            B1_V3_APPEARANCE_ID => B1AppearanceSet::V3,
            B1_V3_SHORT01_APPEARANCE_ID => B1AppearanceSet::V3Short01,
            B1_V4_APPEARANCE_ID => B1AppearanceSet::V4,
            B1_V4_SHORT01_APPEARANCE_ID => B1AppearanceSet::V4Short01,
            _ => {
                return Err(CoreError::new(
                    "invalid_asset",
                    "unknown B1 appearance identity",
                ));
            }
        };
        let canonical = Self::decode(set.manifest_bytes())?;
        if self != &canonical
            || self.format != "nvwa-b1-appearance"
            || self.schema_version != set.schema_version()
            || self.asset_set_id != set.asset_id()
            || self.base_asset_id != set.base().asset_id()
            || self.base_manifest_sha256 != set.base().manifest_sha256()
            || self.files.len()
                != if matches!(
                    set,
                    B1AppearanceSet::V2Short01
                        | B1AppearanceSet::V3Short01
                        | B1AppearanceSet::V4Short01
                ) {
                    14
                } else {
                    13
                }
        {
            return Err(CoreError::new(
                "invalid_asset",
                "B1 appearance requires the exact shipped descriptor and base identity",
            ));
        }
        let mut total = 0usize;
        for (path, file) in &self.files {
            if file.bytes == 0
                || file.bytes > B1_APPEARANCE_MAX_ASSET_BYTES
                || file.license != "CC0-1.0"
                || path
                    .split('/')
                    .any(|part| part.is_empty() || part == "." || part == "..")
                || path
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '\\' | ':' | '?' | '#' | '%'))
            {
                return Err(CoreError::new(
                    "invalid_asset",
                    format!("invalid B1 appearance entry {path}"),
                ));
            }
            total = total
                .checked_add(file.bytes)
                .ok_or_else(|| CoreError::new("invalid_asset", "B1 appearance size overflow"))?;
        }
        if total > B1_APPEARANCE_MAX_TOTAL_ASSET_BYTES {
            return Err(CoreError::new(
                "invalid_asset",
                "B1 appearance assets exceed 8 MiB",
            ));
        }
        Ok(())
    }

    pub fn validate_file_bytes(&self, path: &str, bytes: &[u8]) -> Result<()> {
        self.validate()?;
        let file = self.files.get(path).ok_or_else(|| {
            CoreError::new(
                "invalid_asset",
                format!("unrecognized B1 appearance path {path}"),
            )
        })?;
        if bytes.is_empty() {
            return Err(CoreError::new(
                "asset_missing",
                format!("B1 appearance asset {path} is empty or missing"),
            ));
        }
        if bytes.len() != file.bytes || bytes.len() > B1_APPEARANCE_MAX_ASSET_BYTES {
            return Err(CoreError::new(
                "invalid_asset",
                format!("B1 appearance asset {path} size mismatch"),
            ));
        }
        if appearance_sha256(bytes) != file.sha256 {
            return Err(CoreError::new(
                "asset_hash_mismatch",
                format!("B1 appearance asset {path} SHA-256 mismatch"),
            ));
        }
        Ok(())
    }
}

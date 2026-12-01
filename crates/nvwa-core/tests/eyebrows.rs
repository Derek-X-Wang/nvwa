use nvwa_core::*;
use serde_json::{Value, json};

#[test]
fn eyebrows_are_optional_and_independent_on_the_standard_v4_lower_contour() {
    let original = include_str!("../../../examples/b1-character-lower-contour.nvwa.json");
    let work = SceneDocument::from_json(original).unwrap();
    assert_eq!(work.to_json().unwrap(), original);
    assert_eq!(work.character.appearance.eyebrows(), None);
    let backend = &work.profile.backend;
    for brows in [
        B1Eyebrows { shape: 0, tone: 0 },
        B1Eyebrows {
            shape: 37,
            tone: 61,
        },
        B1Eyebrows {
            shape: 100,
            tone: 100,
        },
    ] {
        let selected = CharacterAppearance::b1_cc0_for_set_with_eyebrows(
            backend,
            B1AppearanceSet::V4,
            false,
            false,
            false,
            Some(brows),
        )
        .unwrap();
        assert_eq!(selected.eyebrows(), Some(brows));
        let wire = serde_json::to_value(&selected).unwrap();
        assert_eq!(
            wire["eyebrows"],
            json!({"shape":brows.shape, "tone":brows.tone})
        );
        assert_eq!(
            serde_json::from_value::<CharacterAppearance>(wire).unwrap(),
            selected
        );
        assert!(
            selected
                .validate_for(&CharacterProfile::b1_running().backend)
                .is_err()
        );
        assert!(
            selected
                .validate_for(&CharacterProfile::b1_character_contour().backend)
                .is_err()
        );
        assert!(
            CharacterAppearance::b1_cc0_for_set_with_eyebrows(
                backend,
                B1AppearanceSet::V4Short01,
                true,
                true,
                true,
                Some(brows),
            )
            .is_err()
        );
    }
}

#[test]
fn eyebrows_reject_malformed_commands_and_works() {
    let work = SceneDocument::from_json(include_str!(
        "../../../examples/b1-character-lower-contour.nvwa.json"
    ))
    .unwrap();
    let mut selection = serde_json::to_value(&work.character.appearance).unwrap();
    selection["eyebrows"] = json!({"shape":0,"tone":100});
    selection["iris_srgb"] = json!([17, 41, 66]);
    let envelope = json!({"command_id":"set-brows","expected_revision":work.revision,"command":{
        "type":"set_appearance","character_id":work.character.id,"appearance":selection}});
    let mut document = serde_json::to_value(&work).unwrap();
    document["character"]["appearance"] = selection.clone();
    let document = document.to_string();
    let envelope = envelope.to_string();
    let good = selection.to_string();
    let decoded = SceneDocument::from_json(&document).unwrap();
    assert_eq!(decoded.character.appearance.iris_srgb(), Some([17, 41, 66]));
    assert!(CommandEnvelope::from_json(&envelope).is_ok());
    let mut invalid = Vec::new();
    for bad in [
        Value::Null,
        json!([0, 100]),
        json!(true),
        json!({"shape":0}),
        json!({"tone":0}),
        json!({"shape":101,"tone":0}),
        json!({"shape":0,"tone":101}),
        json!({"shape":-1,"tone":0}),
        json!({"shape":0,"tone":0.5}),
        json!({"shape":"10","tone":0}),
        json!({"shape":0,"tone":0,"path":"brow.png"}),
    ] {
        let mut value = selection.clone();
        value["eyebrows"] = bad;
        invalid.push(value.to_string());
    }
    invalid.push(good.replace(r#""shape":0"#, r#""shape":0,"shape":100"#));
    invalid.push(good.replace(r#""eyebrows":"#, r#""eyebrows":{},"eyebrows":"#));
    let mut wrong_set = selection.clone();
    wrong_set["asset_set_id"] = json!(B1_V4_SHORT01_APPEARANCE_ID);
    wrong_set["asset_set_sha256"] = json!(B1_V4_SHORT01_APPEARANCE_MANIFEST_SHA256);
    invalid.push(wrong_set.to_string());
    invalid.push(json!({"type":"none","eyebrows":{"shape":0,"tone":0}}).to_string());
    assert!(document.contains(&good) && envelope.contains(&good));
    for bad in invalid {
        assert!(
            SceneDocument::from_json(&document.replacen(&good, &bad, 1)).is_err(),
            "{bad}"
        );
        assert!(
            CommandEnvelope::from_json(&envelope.replacen(&good, &bad, 1)).is_err(),
            "{bad}"
        );
    }
}

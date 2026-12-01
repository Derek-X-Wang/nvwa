/// Fixed CC0 eyebrow inputs, stored separately from the original V4 appearance set.
pub const B1_EYEBROW_FILES: [(&str, &str, usize); 4] = [
    (
        "appearances/eyebrow001/eyebrow001.obj",
        "88b13146395133f3901715e11706cdfd293e5d6087ad7c5e01efe1485a26b513",
        8227,
    ),
    (
        "appearances/eyebrow001/eyebrow001.mhclo",
        "54c8892c2ba577f4152d779ce1f20f7cd323beb8cbd9cb701796165c221b4f5b",
        9141,
    ),
    (
        "appearances/eyebrow001/eyebrow001.mhmat",
        "976e5f4f1d3922d7a11c6e2db233f8b4584b068d00619d5749687e81c92d61fc",
        1098,
    ),
    (
        "appearances/eyebrow001/eyebrow001.png",
        "9940f7d0b1b223709a19b05156ba6f6e9e4dbdbced02d7574f4d51d72c58967b",
        89619,
    ),
];

pub fn verify_b1_eyebrow_file(path: &str, bytes: &[u8]) -> bool {
    B1_EYEBROW_FILES.iter().any(|&(expected, digest, size)| {
        path == expected && bytes.len() == size && crate::appearance_sha256(bytes) == digest
    })
}

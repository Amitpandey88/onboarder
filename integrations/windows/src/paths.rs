use std::path::Path;

/// Strip Windows extended-length prefixes (`\\?\` and `\\?\UNC\`) so paths
/// remain readable across Electron UI lists, Node APIs, and terminal prompts.
pub fn normalize_visible_path(path: &Path) -> String {
    let visible = path.to_string_lossy();
    if let Some(network) = visible.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{network}")
    } else if let Some(local) = visible.strip_prefix(r"\\?\") {
        local.to_string()
    } else {
        visible.into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::normalize_visible_path;
    use std::path::Path;

    #[test]
    fn strips_extended_length_and_unc_prefixes() {
        assert_eq!(
            normalize_visible_path(Path::new(r"\\?\C:\Users\Amit\repo ü")),
            r"C:\Users\Amit\repo ü"
        );
        assert_eq!(
            normalize_visible_path(Path::new(r"\\?\UNC\server\share\repo")),
            r"\\server\share\repo"
        );
        assert_eq!(
            normalize_visible_path(Path::new(r"C:\Projects\onboarder")),
            r"C:\Projects\onboarder"
        );
    }
}

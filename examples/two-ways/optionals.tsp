/** house form: one empty value, and orelse can leave */
function findStation(id: StationId): ?Station {
    let s = stations.get(id) orelse return None;
    if (s.retired) return None;
    Some(s)
}

/** the same, familiar form */
<?ts
function findStation(id: StationId): Station | null {
    const s = stations.get(id) ?? null;
    if (s === null || s.retired) return null;
    return s;
}
?>

/** house form */
function label(s: Station): str {
    s.nick orelse s.name
}

/** the same, familiar form */
<?ts
function label(s: Station): string {
    return s.nick ?? s.name;
}
?>

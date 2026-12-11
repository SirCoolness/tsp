/** Two cursors that walk toward each other or side by side: pairs that sum to a target, dedup, and a merge. */
function pairWithSum(sorted: list[int], target: int): ?(uint, uint) {
    if (!sorted) return None;
    let lo: [*]int = &sorted[0];
    let hi = lo + (len(sorted) - 1);
    while (lo < hi) {
        let s = *lo + *hi;
        if (s == target) return Some((
            uint(lo - &sorted[0]),
            uint(hi - &sorted[0]),
        ));
        if (s < target) { lo += 1; } else { hi -= 1; }
    }
    None
}

/** Drops repeats from a sorted list in place and returns the new length: a reader and a writer. */
function dedup(xs: list[int]): uint {
    if (!xs) return 0;
    let write: [*]int = &xs[0];
    let read = write + 1;
    let end = write + len(xs);
    while (read < end) {
        if (*read != *write) {
            write += 1;
            *write = *read;
        }
        read += 1;
    }
    uint(write - &xs[0]) + 1
}

/** True when the text reads the same both ways, ignoring anything that isn't a letter or digit. */
function isPalindrome(text: str): bool {
    let s: list[str] = text
        |> filter(char => char.isalnum())
        |> map(char => char.lower());
    if (!s) return true;
    let a: [*]str = &s[0];
    let b = a + (len(s) - 1);
    while (a < b) {
        if (*a != *b) return false;
        a += 1;
        b -= 1;
    }
    true
}

/** The longest stretch with no repeated character: a window whose left edge jumps past the repeat. */
function longestUnique(text: str): uint {
    let last: dict[str, int] = {};
    let left = 0;
    let best = 0;
    for right, c in enumerate(text) {
        if (c in last && last[c] >= left) left = last[c] + 1;
        last[c] = right;
        best = max(best, right - left + 1);
    }
    uint(best)
}

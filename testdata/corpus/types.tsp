/** Records: defaults, lazy fields, versions, generic newtypes and the deep merge. */
newtype Ref<T> = (str, int);
/* <- keyword */
/*      ^ type */
record RetryPolicy(tries: u8 = 3, wait: duration = duration.seconds(2));
/* <- keyword */
/*     ^ type */
/*                        ^ type */
/*                             ^ number */
record Invoice {
    lines: list[Line];
    lazy total: Money => sum([l.amount for l in this.lines]);
/*  ^ keyword */
/*              ^ type */
/*                       ^ function */
}
@version(2)
/* <- attribute */
/*       ^ number */
record Prefs {
    theme: Theme;
    @version(1) record V1(darkMode: bool);
    static migrate(old: V1): Prefs => Prefs(theme = if (old.darkMode) { .Dark } else { .Light });
/*  ^ keyword */
/*         ^ function */
/*                                                                       ^ enum-member */
}
let file = try patch<Settings>.parse(read("settings.json"));
/*             ^ type */
/*                   ^ type */
let shown = Box<Money>.parse(raw);
/*          ^ type */
/*              ^ type */
let settings = merge(defaults, file, env);
/*             ^ function */

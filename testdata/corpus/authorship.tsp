/** Who decided what: @user and @agent, on declarations and blocks. */
@user interface Moderator {
/* <- attribute */
/*    ^ keyword */
    review(c: Comment): Verdict;
}
@agent("model", 2026-12-11)
/* <- attribute */
/*     ^ string */
/*              ^ date */
class RulesModerator implements Moderator {
    review(c: Comment): Verdict {
        @user {
/*      ^ attribute */
            if (c.author in moderators) return Verdict(c, "allow");
/*                       ^ keyword */
        }
        classify(c)
    }
}

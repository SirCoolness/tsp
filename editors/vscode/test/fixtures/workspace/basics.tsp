/** A player and their score. */
record Player(name: str, score: int);

/* the top three, highest first */
function podium(players: list[Player]): list[Player] {
    let top = players |> sortBy(player => -player.score) |> take(3);
    return top;
}

let greeting = "hello";

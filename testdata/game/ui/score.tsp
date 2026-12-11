/** Show the round on the scoreboard. */
function caption(round: Round): str => `Round ${round.number}`;
function caption(number: int): str => `Round ${number}`;

flow opening(number: int): str {
    round = start(number);
    caption(round)
}

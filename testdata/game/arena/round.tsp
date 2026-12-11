enum Phase { Ready, Playing, Finished }
record Round(number: int, phase: Phase);

function start(number: int): Round => Round(number, Phase.Playing);

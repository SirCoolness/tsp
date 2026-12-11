/* What the README's example leaves out, so its names resolve: scripts/readme-images reads this beside the example. */
record Order(roast: str, size: str);
record Bag(roast: str, open: bool);
record Dose(roast: str, grams: int);
record Shot(dose: Dose);
record Cup(shots: list[Shot]);
record Receipt(order: Order, cups: int);

function pull(dose: Dose): Shot { ??? }
function pour(order: Order, shots: list[Shot]): Cup { ??? }
function charge(order: Order, cup: Cup): !Receipt { ??? }

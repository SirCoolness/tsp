/** Other languages inside TSP, and tagged templates. */
function score(rows: list[Row]): float <?python
/*                                     ^ tag */
    import numpy as np
#   ^ embedded
    return float(np.percentile([r.amount for r in rows], 90))
#   ^ embedded
?>
/* <- tag */
let p90: float = <?python np.percentile(amounts, 90) ?>;
/*               ^ tag */
/*                        ^ embedded */
/*                                                   ^ tag */
let q = sql`select * from orders where id = ${id}`;
/*      ^ function */

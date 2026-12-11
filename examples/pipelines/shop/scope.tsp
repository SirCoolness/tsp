/* Every file under shop/ sees these: each area's entry points, named once. */
import { fromWebForm, fromCsv, fromCall } from shop.sources;
import { inStock, backorder, price } from shop.stock;
import { needsReview, review, approve } from shop.review;
import { charge, invoice, redeem } from shop.payments;
import { fulfil } from shop.fulfil;

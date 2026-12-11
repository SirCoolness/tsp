/** A NestJS GraphQL catalogue whose per-entity resolvers are generated, not copied: three entities, one generator, distilled. */

/** A product category. */
@table @export(.graphql) @crud
record Category {
    @key id: uuid;
    name: str;
    @unique slug: str;
    products: many Product.category;
}

/** Something for sale. Its listing shows active products only. */
@table @export(.graphql) @crud
record Product {
    @key id: uuid;
    title: str;
    price: decimal(10, 2);
    active: bool = true;
    category: Ref<Category>;
    reviews: many Review.product;
}

/** A customer's review of a product. */
@table @export(.graphql) @crud
record Review {
    @key id: uuid;
    stars: u8;
    body: str;
    product: Ref<Product>;
}

/** An attribute: a table that gets the generated queries and mutations. */
@attribute record crud();

/** A page of a listing: 20 by default, never more than 100. */
@user /* original: pagination.ts */
record Page(offset: u32 = 0, limit: u8 = 20) {
    static check(p: Page): !Page =>
        if (1 <= p.limit <= 100) { p } else { Err("limit must be 1 to 100") };
}

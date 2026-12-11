/** The generator: one generic resolver, made for each `@crud` table, with the same five operations and a field per relation. */

/** What a create takes: the table's fields but its key, each relation by its id. */
comptime function CreateInput<T>(): type {
    reflect<T>().fields
        |> filter(field => !field.has(@key) && !(field.type is many))
        |> map(inputField)
        |> Type.record
}

/** A field as a create takes it: a relation by its id. */
comptime function inputField(f: Field): Field {
    if (f.type is Ref) {
        Field(`${f.name}Id`, uuid, default = f.default)
    } else {
        Field(f.name, f.type, default = f.default)
    }
}

/** What an update takes: the create's fields, each optional. */
type UpdateInput<T> = patch<CreateInput<T>()>;

/** The five operations every entity gets; writes are for admins only. */
@user /* original: product.resolver.ts, category.resolver.ts, review.resolver.ts: the same five in each */
@export(.graphql)
class Crud<T extends record> {
    @query(name = nameof(T).lower())
    async one(id: uuid): !T => (await Rows<T>.get(id)) orelse Err(`${nameof(T)} ${id} not found`);

    @query(name = `${nameof(T).lower()}s`)
    async all(**page: Page): !list[T] => await Rows<T>.slice(
        page.offset,
        take = (try Page.check(page)).limit,
    );

    @mutation @guard(.Admin)
    async create(input: CreateInput<T>()): !T =>
        await Rows<T>.insert(T(**input));

    @mutation @guard(.Admin)
    async update(id: uuid, input: UpdateInput<T>): !T =>
        await Rows<T>.save(merge(try await this.one(id), input));

    @mutation @guard(.Admin)
    async delete(id: uuid): bool => (await Rows<T>.delete(id)) > 0;

    /** Each relation of T is a field of its own, resolved by following it. */
    @resolveFields(reflect<T>().fields
        |> filter(field => field.type is Ref | many)
        |> map(field => field.name))
    async related(parent: T, field: fieldof T): !json =>
        await getattr(parent, field);
}

/** Every `@crud` table's resolver, found when compiling: a new table with `@crud` gets one with nothing written. */
comptime function resolvers(): list[type] {
    reflect.types(namespace = catalog)
        |> filter(table => table.has(@crud))
        |> map(table => Crud<table>)
}

/** The one rule the generator can't know: a category lists its active products only. */
@user /* original: category.resolver.ts, products */
@around(Category.products)
async function activeOnly(original: typeof Category.products, self: Category): !list[Product] {
    (try await original()) |> filter(product => product.active)
}

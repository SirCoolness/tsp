import { NotFoundException, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from "@nestjs/graphql";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AdminGuard } from "../auth/admin.guard";
import { Category, CreateProductInput, Product, Review, UpdateProductInput } from "./entities";
import { PageArgs } from "./pagination";

@Resolver(() => Product)
export class ProductResolver {
  constructor(
    @InjectRepository(Product) private readonly repo: Repository<Product>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(Review) private readonly reviewRepo: Repository<Review>,
  ) {}

  @Query(() => Product, { name: "product" })
  async findOne(@Args("id", { type: () => ID }) id: string): Promise<Product> {
    const found = await this.repo.findOneBy({ id });
    if (!found) throw new NotFoundException(`Product ${id} not found`);
    return found;
  }

  @Query(() => [Product], { name: "products" })
  findAll(@Args() page: PageArgs): Promise<Product[]> {
    return this.repo.find({ skip: page.offset, take: page.limit });
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Product)
  createProduct(@Args("input") input: CreateProductInput): Promise<Product> {
    return this.repo.save(this.repo.create(input as any));
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Product)
  async updateProduct(
    @Args("id", { type: () => ID }) id: string,
    @Args("input") input: UpdateProductInput,
  ): Promise<Product> {
    const existing = await this.findOne(id);
    return this.repo.save({ ...existing, ...input });
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Boolean)
  async deleteProduct(@Args("id", { type: () => ID }) id: string): Promise<boolean> {
    const result = await this.repo.delete(id);
    return (result.affected ?? 0) > 0;
  }

  @ResolveField(() => Category)
  category(@Parent() product: Product): Promise<Category> {
    return this.categories.findOneByOrFail({ id: product.category.id });
  }

  @ResolveField(() => [Review])
  reviews(@Parent() product: Product): Promise<Review[]> {
    return this.reviewRepo.find({ where: { product: { id: product.id } } });
  }
}

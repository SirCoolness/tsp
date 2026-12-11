import { NotFoundException, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from "@nestjs/graphql";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AdminGuard } from "../auth/admin.guard";
import { Category, CreateCategoryInput, Product, Review, UpdateCategoryInput } from "./entities";
import { PageArgs } from "./pagination";

@Resolver(() => Category)
export class CategoryResolver {
  constructor(
    @InjectRepository(Category) private readonly repo: Repository<Category>,
    @InjectRepository(Product) private readonly productRepo: Repository<Product>,
  ) {}

  @Query(() => Category, { name: "category" })
  async findOne(@Args("id", { type: () => ID }) id: string): Promise<Category> {
    const found = await this.repo.findOneBy({ id });
    if (!found) throw new NotFoundException(`Category ${id} not found`);
    return found;
  }

  @Query(() => [Category], { name: "categorys" })
  findAll(@Args() page: PageArgs): Promise<Category[]> {
    return this.repo.find({ skip: page.offset, take: page.limit });
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Category)
  createCategory(@Args("input") input: CreateCategoryInput): Promise<Category> {
    return this.repo.save(this.repo.create(input as any));
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Category)
  async updateCategory(
    @Args("id", { type: () => ID }) id: string,
    @Args("input") input: UpdateCategoryInput,
  ): Promise<Category> {
    const existing = await this.findOne(id);
    return this.repo.save({ ...existing, ...input });
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Boolean)
  async deleteCategory(@Args("id", { type: () => ID }) id: string): Promise<boolean> {
    const result = await this.repo.delete(id);
    return (result.affected ?? 0) > 0;
  }

  @ResolveField(() => [Product])
  products(@Parent() category: Category): Promise<Product[]> {
    return this.productRepo.find({ where: { category: { id: category.id }, active: true } });
  }
}

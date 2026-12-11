import { NotFoundException, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from "@nestjs/graphql";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AdminGuard } from "../auth/admin.guard";
import { Category, CreateReviewInput, Product, Review, UpdateReviewInput } from "./entities";
import { PageArgs } from "./pagination";

@Resolver(() => Review)
export class ReviewResolver {
  constructor(
    @InjectRepository(Review) private readonly repo: Repository<Review>,
    @InjectRepository(Product) private readonly productRepo: Repository<Product>,
  ) {}

  @Query(() => Review, { name: "review" })
  async findOne(@Args("id", { type: () => ID }) id: string): Promise<Review> {
    const found = await this.repo.findOneBy({ id });
    if (!found) throw new NotFoundException(`Review ${id} not found`);
    return found;
  }

  @Query(() => [Review], { name: "reviews" })
  findAll(@Args() page: PageArgs): Promise<Review[]> {
    return this.repo.find({ skip: page.offset, take: page.limit });
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Review)
  createReview(@Args("input") input: CreateReviewInput): Promise<Review> {
    return this.repo.save(this.repo.create(input as any));
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Review)
  async updateReview(
    @Args("id", { type: () => ID }) id: string,
    @Args("input") input: UpdateReviewInput,
  ): Promise<Review> {
    const existing = await this.findOne(id);
    return this.repo.save({ ...existing, ...input });
  }

  @UseGuards(AdminGuard)
  @Mutation(() => Boolean)
  async deleteReview(@Args("id", { type: () => ID }) id: string): Promise<boolean> {
    const result = await this.repo.delete(id);
    return (result.affected ?? 0) > 0;
  }

  @ResolveField(() => Product)
  product(@Parent() review: Review): Promise<Product> {
    return this.productRepo.findOneByOrFail({ id: review.product.id });
  }
}

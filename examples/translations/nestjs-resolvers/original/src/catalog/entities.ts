import { Field, ID, InputType, Int, ObjectType, PartialType } from "@nestjs/graphql";
import { Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn } from "typeorm";

@ObjectType()
@Entity()
export class Category {
  @Field(() => ID)
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Field()
  @Column()
  name: string;

  @Field()
  @Column({ unique: true })
  slug: string;

  @OneToMany(() => Product, (p) => p.category)
  products: Product[];
}

@ObjectType()
@Entity()
export class Product {
  @Field(() => ID)
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Field()
  @Column()
  title: string;

  @Field(() => Int)
  @Column("int")
  priceCents: number;

  @Field()
  @Column({ default: true })
  active: boolean;

  @ManyToOne(() => Category, (c) => c.products)
  category: Category;

  @OneToMany(() => Review, (r) => r.product)
  reviews: Review[];
}

@ObjectType()
@Entity()
export class Review {
  @Field(() => ID)
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Field(() => Int)
  @Column("int")
  stars: number;

  @Field()
  @Column()
  body: string;

  @ManyToOne(() => Product, (p) => p.reviews)
  product: Product;
}

@InputType()
export class CreateCategoryInput {
  @Field() name: string;
  @Field() slug: string;
}
@InputType()
export class UpdateCategoryInput extends PartialType(CreateCategoryInput) {}

@InputType()
export class CreateProductInput {
  @Field() title: string;
  @Field(() => Int) priceCents: number;
  @Field(() => ID) categoryId: string;
}
@InputType()
export class UpdateProductInput extends PartialType(CreateProductInput) {}

@InputType()
export class CreateReviewInput {
  @Field(() => Int) stars: number;
  @Field() body: string;
  @Field(() => ID) productId: string;
}
@InputType()
export class UpdateReviewInput extends PartialType(CreateReviewInput) {}

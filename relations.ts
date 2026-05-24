import { relations } from "drizzle-orm";
import {
  customers,
  rewardTiers,
  rewards,
  pointTransactions,
  rewardRedemptions,
  adminUsers,
} from "./schema";

export const customersRelations = relations(customers, ({ one, many }) => ({
  currentTier: one(rewardTiers, {
    fields: [customers.currentTierId],
    references: [rewardTiers.id],
  }),
  pointTransactions: many(pointTransactions),
  rewardRedemptions: many(rewardRedemptions),
}));

export const rewardTiersRelations = relations(rewardTiers, ({ many }) => ({
  customers: many(customers),
}));

export const rewardsRelations = relations(rewards, ({ many }) => ({
  rewardRedemptions: many(rewardRedemptions),
}));

export const pointTransactionsRelations = relations(
  pointTransactions,
  ({ one }) => ({
    customer: one(customers, {
      fields: [pointTransactions.customerId],
      references: [customers.id],
    }),
    admin: one(adminUsers, {
      fields: [pointTransactions.adminId],
      references: [adminUsers.id],
    }),
  })
);

export const rewardRedemptionsRelations = relations(
  rewardRedemptions,
  ({ one }) => ({
    customer: one(customers, {
      fields: [rewardRedemptions.customerId],
      references: [customers.id],
    }),
    reward: one(rewards, {
      fields: [rewardRedemptions.rewardId],
      references: [rewards.id],
    }),
    approver: one(adminUsers, {
      fields: [rewardRedemptions.approvedBy],
      references: [adminUsers.id],
    }),
  })
);

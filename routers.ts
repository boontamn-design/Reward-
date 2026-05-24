import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { publicProcedure, router, protectedProcedure } from "./_core/trpc";
import {
  createCustomer,
  getCustomerById,
  getCustomerByPhoneNumber,
  createOrUpdateCustomer,
  getRewardTiers,
  getRewardTierById,
  createRewardTier,
  updateRewardTier,
  getActiveRewards,
  getRewardById,
  createReward,
  updateReward,
  addPointTransaction,
  getPointTransactionHistory,
  redeemReward,
  getRewardRedemptions,
  getPendingRedemptions,
  approveRedemption,
  rejectRedemption,
  getAdminByPhoneNumber,
  createAdminUser,
  getAdminById,
  getStatistics,
} from "./db";

// Helper to hash PIN (simple bcrypt-like, use bcrypt in production)
async function hashPin(pin: string): Promise<string> {
  // For demo, use simple encoding. In production, use bcrypt or argon2
  return Buffer.from(pin).toString("base64");
}

async function verifyPinHash(pin: string, hash: string): Promise<boolean> {
  const computed = await hashPin(pin);
  return computed === hash;
}

// Define procedures
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin" && ctx.user.role !== "super_admin") {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next({ ctx });
});

const superAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "super_admin") {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next({ ctx });
});

export const appRouter = router({
  system: router({
    notifyOwner: publicProcedure
      .input(z.object({ title: z.string(), content: z.string() }))
      .mutation(async ({ input }) => {
        // Placeholder for owner notification
        console.log(`[Notification] ${input.title}: ${input.content}`);
        return { success: true };
      }),
  }),

  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      ctx.res.clearCookie("session", { path: "/" });
      return { success: true } as const;
    }),
  }),

  // ===== Customer Procedures =====
  customer: router({
    // Register or login customer with phone + PIN
    verifyPin: publicProcedure
      .input(z.object({ phoneNumber: z.string().min(1), pin: z.string().min(6) }))
      .mutation(async ({ input }) => {
        const customer = await getCustomerByPhoneNumber(input.phoneNumber);
        if (!customer) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Customer not found" });
        }

        const isValid = await verifyPinHash(input.pin, customer.pin);
        if (!isValid) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid PIN" });
        }

        return { customerId: customer.id, name: customer.name };
      }),

    // Create new customer
    create: publicProcedure
      .input(
        z.object({
          phoneNumber: z.string().min(1),
          name: z.string().min(1),
          email: z.string().email().optional(),
          pin: z.string().min(6),
        })
      )
      .mutation(async ({ input }) => {
        const existing = await getCustomerByPhoneNumber(input.phoneNumber);
        if (existing) {
          throw new TRPCError({ code: "CONFLICT", message: "Customer already exists" });
        }

        const hashedPin = await hashPin(input.pin);
        return await createCustomer({
          phoneNumber: input.phoneNumber,
          name: input.name,
          email: input.email || null,
          pin: hashedPin,
          totalPoints: 0,
          isActive: true,
        });
      }),

    // Get customer profile with tier info
    getProfile: publicProcedure
      .input(z.object({ customerId: z.number() }))
      .query(async ({ input }) => {
        const customer = await getCustomerById(input.customerId);
        if (!customer) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Customer not found" });
        }

        const tiers = await getRewardTiers();
        let currentTier = tiers[0];
        let nextTier = null;

        // Find current tier
        for (const tier of tiers) {
          if (customer.totalPoints >= tier.minPoints) {
            if (!tier.maxPoints || customer.totalPoints <= tier.maxPoints) {
              currentTier = tier;
              break;
            }
          }
        }

        // Find next tier
        for (const tier of tiers) {
          if (tier.minPoints > customer.totalPoints) {
            nextTier = tier;
            break;
          }
        }

        const progressToNextTier = nextTier
          ? Math.min(
              100,
              Math.round(
                ((customer.totalPoints - currentTier.minPoints) /
                  (nextTier.minPoints - currentTier.minPoints)) *
                  100
              )
            )
          : 100;

        return {
          ...customer,
          currentTier,
          nextTier,
          progressToNextTier,
        };
      }),

    // Get point transaction history
    getPointHistory: publicProcedure
      .input(z.object({ customerId: z.number(), limit: z.number().optional() }))
      .query(async ({ input }) => {
        return await getPointTransactionHistory(input.customerId, input.limit || 50);
      }),

    // Get redemption history
    getRedemptionHistory: publicProcedure
      .input(z.object({ customerId: z.number() }))
      .query(async ({ input }) => {
        return await getRewardRedemptions(input.customerId);
      }),

    // Redeem a reward
    redeem: publicProcedure
      .input(z.object({ customerId: z.number(), rewardId: z.number() }))
      .mutation(async ({ input }) => {
        return await redeemReward(input.customerId, input.rewardId);
      }),
  }),

  // ===== Admin Procedures =====
  admin: router({
    // Admin login with phone + PIN
    verifyPin: publicProcedure
      .input(z.object({ phoneNumber: z.string().min(1), pin: z.string().min(6) }))
      .mutation(async ({ input }) => {
        const admin = await getAdminByPhoneNumber(input.phoneNumber);
        if (!admin) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Admin not found" });
        }

        const isValid = await verifyPinHash(input.pin, admin.pin);
        if (!isValid) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid PIN" });
        }

        return { adminId: admin.id, name: admin.name, role: admin.role };
      }),

    // Search customer by phone
    searchByPhone: publicProcedure
      .input(z.object({ phoneNumber: z.string().min(1) }))
      .query(async ({ input }) => {
        const customer = await getCustomerByPhoneNumber(input.phoneNumber);
        if (!customer) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Customer not found" });
        }
        return customer;
      }),

    // Add points to customer
    addPoints: adminProcedure
      .input(
        z.object({
          customerId: z.number(),
          points: z.number().positive(),
          reason: z.string(),
          notes: z.string().optional(),
          adminId: z.number(),
          adminName: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        const customer = await getCustomerById(input.customerId);
        if (!customer) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Customer not found" });
        }

        return await addPointTransaction({
          customerId: input.customerId,
          points: input.points,
          reason: input.reason,
          notes: input.notes || null,
          adminId: input.adminId,
          adminName: input.adminName,
        });
      }),

    // Remove points from customer
    removePoints: adminProcedure
      .input(
        z.object({
          customerId: z.number(),
          points: z.number().positive(),
          reason: z.string(),
          notes: z.string().optional(),
          adminId: z.number(),
          adminName: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        const customer = await getCustomerById(input.customerId);
        if (!customer) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Customer not found" });
        }

        return await addPointTransaction({
          customerId: input.customerId,
          points: -input.points,
          reason: input.reason,
          notes: input.notes || null,
          adminId: input.adminId,
          adminName: input.adminName,
        });
      }),

    // Get pending redemptions
    getPendingRedemptions: adminProcedure.query(async () => {
      return await getPendingRedemptions();
    }),

    // Approve redemption
    approveRedemption: adminProcedure
      .input(z.object({ redemptionId: z.number(), adminId: z.number(), adminName: z.string() }))
      .mutation(async ({ input }) => {
        return await approveRedemption(input.redemptionId, input.adminId, input.adminName);
      }),

    // Reject redemption
    rejectRedemption: adminProcedure
      .input(z.object({ redemptionId: z.number(), rejectionReason: z.string() }))
      .mutation(async ({ input }) => {
        return await rejectRedemption(input.redemptionId, input.rejectionReason);
      }),

    // Get statistics
    getStatistics: adminProcedure.query(async () => {
      return await getStatistics();
    }),
  }),

  // ===== Super Admin Procedures =====
  superAdmin: router({
    // Create reward
    createReward: superAdminProcedure
      .input(
        z.object({
          name: z.string(),
          description: z.string().optional(),
          pointsRequired: z.number().positive(),
          quantity: z.number().optional(),
          category: z.string().optional(),
          image: z.string().optional(),
          expiryDate: z.date().optional(),
        })
      )
      .mutation(async ({ input }) => {
        return await createReward({
          name: input.name,
          description: input.description || null,
          pointsRequired: input.pointsRequired,
          quantity: input.quantity || null,
          quantityRemaining: input.quantity || null,
          category: input.category || null,
          image: input.image || null,
          isActive: true,
          expiryDate: input.expiryDate || null,
        });
      }),

    // Update reward
    updateReward: superAdminProcedure
      .input(
        z.object({
          rewardId: z.number(),
          name: z.string().optional(),
          description: z.string().optional(),
          pointsRequired: z.number().optional(),
          quantity: z.number().optional(),
          category: z.string().optional(),
          image: z.string().optional(),
          isActive: z.boolean().optional(),
          expiryDate: z.date().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const { rewardId, ...updates } = input;
        return await updateReward(rewardId, updates);
      }),

    // Delete reward (soft delete)
    deleteReward: superAdminProcedure
      .input(z.object({ rewardId: z.number() }))
      .mutation(async ({ input }) => {
        return await updateReward(input.rewardId, { isActive: false });
      }),

    // Get all rewards
    getRewards: superAdminProcedure.query(async () => {
      return await getActiveRewards();
    }),

    // Create reward tier
    createRewardTier: superAdminProcedure
      .input(
        z.object({
          name: z.string(),
          minPoints: z.number(),
          maxPoints: z.number().optional(),
          description: z.string().optional(),
          benefits: z.array(z.string()).optional(),
          color: z.string().optional(),
          icon: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        return await createRewardTier({
          name: input.name,
          minPoints: input.minPoints,
          maxPoints: input.maxPoints || null,
          description: input.description || null,
          benefits: input.benefits ? JSON.stringify(input.benefits) : null,
          color: input.color || null,
          icon: input.icon || null,
        });
      }),

    // Update reward tier
    updateRewardTier: superAdminProcedure
      .input(
        z.object({
          tierId: z.number(),
          name: z.string().optional(),
          minPoints: z.number().optional(),
          maxPoints: z.number().optional(),
          description: z.string().optional(),
          benefits: z.array(z.string()).optional(),
          color: z.string().optional(),
          icon: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const { tierId, benefits, ...updates } = input;
        const updateData: any = updates;
        if (benefits) {
          updateData.benefits = JSON.stringify(benefits);
        }
        return await updateRewardTier(tierId, updateData);
      }),

    // Get all reward tiers
    getRewardTiers: superAdminProcedure.query(async () => {
      return await getRewardTiers();
    }),
  }),

  // ===== Reward Procedures =====
  reward: router({
    // Get available rewards
    getAvailable: publicProcedure.query(async () => {
      return await getActiveRewards();
    }),

    // Get reward details
    getById: publicProcedure
      .input(z.object({ rewardId: z.number() }))
      .query(async ({ input }) => {
        const reward = await getRewardById(input.rewardId);
        if (!reward) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Reward not found" });
        }
        return reward;
      }),
  }),

  // ===== Tier Procedures =====
  tier: router({
    // Get all tiers
    getAll: publicProcedure.query(async () => {
      return await getRewardTiers();
    }),

    // Get tier by ID
    getById: publicProcedure
      .input(z.object({ tierId: z.number() }))
      .query(async ({ input }) => {
        const tier = await getRewardTierById(input.tierId);
        if (!tier) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Tier not found" });
        }
        return tier;
      }),
  }),
});

export type AppRouter = typeof appRouter;

import type { UserRole } from "@/api/types";

const RANK: Record<UserRole, number> = { evaluator: 1, reviewer: 2, admin: 3 };

export function hasRole(role: UserRole | undefined, minimum: UserRole): boolean {
  return role !== undefined && RANK[role] >= RANK[minimum];
}

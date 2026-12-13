import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { usersApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { User, UserRole } from "@/api/types";
import { useAuth } from "@/auth/AuthContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { controlClass } from "@/components/ui/Field";
import { Pagination } from "@/components/ui/Pagination";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";

const PAGE_SIZE = 10;

export function UsersCard() {
  const { user: me } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<User | null>(null);
  const users = useQuery({
    queryKey: queryKeys.users({ page }),
    queryFn: () => usersApi.list({ page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; role?: UserRole; is_active?: boolean }) => usersApi.update(id, body),
    onSuccess: () => {
      setPending(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: () => setPending(null),
  });

  return (
    <Card>
      <CardHeader title="Users" description="Grant reviewer or admin access, or deactivate accounts." />
      {update.isError && <div className="px-5 pt-4"><InlineAlert>{errorMessage(update.error)}</InlineAlert></div>}
      {users.isLoading && <LoadingState />}
      {users.isError && <ErrorState error={users.error} onRetry={() => users.refetch()} />}
      {users.data && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-5 py-2.5 font-medium">Name</th>
                <th className="px-5 py-2.5 font-medium">Role</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {users.data.items.map((u) => {
                const self = u.id === me?.id;
                return (
                  <tr key={u.id}>
                    <td className="px-5 py-2.5">
                      <p className="font-medium">{u.full_name}{self && <span className="ms-1 text-xs text-slate-500">(you)</span>}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-5 py-2.5">
                      <select
                        aria-label={`Role for ${u.full_name}`}
                        className={`${controlClass} w-36`}
                        value={u.role}
                        disabled={self || update.isPending}
                        onChange={(e) => update.mutate({ id: u.id, role: e.target.value as UserRole })}
                      >
                        <option value="evaluator">Evaluator</option>
                        <option value="reviewer">Reviewer</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="px-5 py-2.5">
                      <Badge tone={u.is_active ? "success" : "neutral"}>{u.is_active ? "Active" : "Deactivated"}</Badge>
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      {!self && (
                        <Button variant={u.is_active ? "secondary" : "ghost"} size="sm" onClick={() => (u.is_active ? setPending(u) : update.mutate({ id: u.id, is_active: true }))}>
                          {u.is_active ? "Deactivate" : "Reactivate"}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="border-t border-slate-200 px-5 dark:border-slate-800">
            <Pagination page={users.data.page} pages={users.data.pages} total={users.data.total} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </div>
        </div>
      )}
      <ConfirmDialog
        open={pending !== null}
        title={`Deactivate ${pending?.full_name ?? ""}?`}
        confirmLabel="Deactivate"
        tone="danger"
        loading={update.isPending}
        onConfirm={() => pending && update.mutate({ id: pending.id, is_active: false })}
        onCancel={() => setPending(null)}
      >
        They will be signed out immediately and cannot sign in until reactivated. Their past evaluations are kept.
      </ConfirmDialog>
    </Card>
  );
}

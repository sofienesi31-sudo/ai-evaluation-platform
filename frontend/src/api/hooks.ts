import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { projectsApi, queueApi } from "./endpoints";

export const queryKeys = {
  projects: ["projects"] as const,
  criteria: (projectId: string) => ["projects", projectId, "criteria"] as const,
  queue: (status?: string) => ["queue", status ?? "all"] as const,
  tasks: (params: object) => ["tasks", params] as const,
  task: (id: string) => ["task", id] as const,
  taskAssignments: (id: string) => ["task", id, "assignments"] as const,
  workspace: (id: string) => ["workspace", id] as const,
  evaluations: (params: object) => ["evaluations", params] as const,
  evaluation: (id: string) => ["evaluation", id] as const,
  directory: ["users", "directory"] as const,
  users: (params: object) => ["users", params] as const,
  datasets: (projectId?: string) => ["datasets", projectId ?? "all"] as const,
  analytics: (filters: object) => ["analytics", filters] as const,
  agreement: (filters: object) => ["analytics", "agreement", filters] as const,
  disagreements: (params: object) => ["disagreements", params] as const,
  disagreement: (taskId: string) => ["disagreements", "detail", taskId] as const,
};

export function useProjects() {
  return useQuery({ queryKey: queryKeys.projects, queryFn: projectsApi.list });
}

/** Claim the next task in a project and open it in the workspace. */
export function useClaimNext() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => queueApi.claimNext(projectId),
    onSuccess: (assignment) => {
      void queryClient.invalidateQueries({ queryKey: ["queue"] });
      navigate(`/workspace/${assignment.id}`);
    },
  });
}

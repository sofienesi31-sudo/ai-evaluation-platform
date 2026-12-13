import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";

import { projectsApi } from "@/api/endpoints";
import { queryKeys, useProjects } from "@/api/hooks";
import { useAuth } from "@/auth/AuthContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { hasRole } from "@/lib/roles";
import { type Theme, useTheme } from "@/theme/ThemeContext";

import { ProjectSettingsCard } from "./ProjectSettingsCard";
import { QualitySettingsCard } from "./QualitySettingsCard";
import { RubricEditor } from "./RubricEditor";
import { UsersCard } from "./UsersCard";

function AppearanceCard() {
  const { theme, setTheme } = useTheme();
  return (
    <Card>
      <CardHeader title="Appearance" />
      <fieldset className="flex flex-wrap gap-4 px-5 py-4">
        <legend className="sr-only">Theme</legend>
        {(["light", "dark", "system"] as Theme[]).map((t) => (
          <label key={t} className="flex items-center gap-2 text-sm">
            <input type="radio" name="theme" checked={theme === t} onChange={() => setTheme(t)} className="accent-indigo-600" />
            {t === "system" ? "Match system" : t.charAt(0).toUpperCase() + t.slice(1)}
          </label>
        ))}
      </fieldset>
    </Card>
  );
}

function CreateProjectDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => projectsApi.create({ name: name.trim() }),
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      setName("");
      onCreated(project.id);
      onClose();
    },
  });
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) create.mutate();
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New project"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="project-form" loading={create.isPending} disabled={!name.trim()}>Create</Button>
        </>
      }
    >
      <form id="project-form" onSubmit={onSubmit} className="space-y-3">
        {create.isError && <InlineAlert>{errorMessage(create.error)}</InlineAlert>}
        <TextField label="Project name" value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
        <p className="text-xs text-slate-500 dark:text-slate-400">New projects start blind, with the default seven-criterion rubric.</p>
      </form>
    </Modal>
  );
}

function ProjectAdmin() {
  const projects = useProjects();
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(false);
  const project = projects.data?.find((p) => p.id === selected) ?? projects.data?.[0];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">Projects</h2>
        <div className="flex items-end gap-2">
          {projects.data && projects.data.length > 0 && (
            <SelectField label="Project" value={project?.id ?? ""} onChange={(e) => setSelected(e.target.value)} wrapperClassName="w-60">
              {projects.data.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </SelectField>
          )}
          <Button variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
            New project
          </Button>
        </div>
      </div>
      {projects.isLoading && <LoadingState />}
      {projects.isError && <ErrorState error={projects.error} onRetry={() => projects.refetch()} />}
      {projects.isSuccess && projects.data.length === 0 && (
        <Card><EmptyState title="No projects yet" description="Create a project to start adding tasks." /></Card>
      )}
      {project && (
        <div className="grid gap-4 xl:grid-cols-2">
          <ProjectSettingsCard key={`settings-${project.id}`} project={project} />
          <RubricEditor key={`rubric-${project.id}`} projectId={project.id} />
          <QualitySettingsCard key={`qc-${project.id}`} project={project} />
        </div>
      )}
      <CreateProjectDialog open={creating} onClose={() => setCreating(false)} onCreated={setSelected} />
    </section>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = hasRole(user?.role, "admin");
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader title="Settings" />
      <div className="grid gap-4 md:grid-cols-2">
        <AppearanceCard />
        <Card>
          <CardHeader title="Your account" />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-5 py-4 text-sm">
            <dt className="text-slate-500">Name</dt>
            <dd>{user?.full_name}</dd>
            <dt className="text-slate-500">Email</dt>
            <dd>{user?.email}</dd>
            <dt className="text-slate-500">Role</dt>
            <dd><Badge tone="accent">{user?.role}</Badge></dd>
          </dl>
        </Card>
      </div>
      {isAdmin && (
        <>
          <ProjectAdmin />
          <UsersCard />
        </>
      )}
    </div>
  );
}

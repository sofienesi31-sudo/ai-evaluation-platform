import { ClipboardCheck } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { ApiError } from "@/api/client";
import { authApi } from "@/api/endpoints";
import { useAuth } from "@/auth/AuthContext";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Field";
import { InlineAlert } from "@/components/ui/States";

type Mode = "login" | "register";
type Errors = Partial<Record<"email" | "password" | "full_name" | "confirm", string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCredentials(
  mode: Mode,
  values: { email: string; password: string; full_name: string; confirm: string },
): Errors {
  const errors: Errors = {};
  if (!EMAIL_RE.test(values.email.trim())) errors.email = "Enter a valid email address.";
  if (!values.password) errors.password = "Enter your password.";
  if (mode === "register") {
    if (!values.full_name.trim()) errors.full_name = "Enter your name.";
    if (values.password.length < 10) errors.password = "Use at least 10 characters.";
    else if (!/[A-Za-z]/.test(values.password) || !/\d/.test(values.password))
      errors.password = "Include at least one letter and one number.";
    if (values.confirm !== values.password) errors.confirm = "Passwords do not match.";
  }
  return errors;
}

export function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>("login");
  const [values, setValues] = useState({ email: "", password: "", full_name: "", confirm: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? "/";
  if (status === "authenticated") return <Navigate to={from} replace />;

  const set = (field: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [field]: event.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const found = validateCredentials(mode, values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      if (mode === "register") {
        await authApi.register({ email: values.email.trim(), full_name: values.full_name.trim(), password: values.password });
      }
      await login(values.email.trim(), values.password);
      navigate(from, { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors() as Errors);
        setFormError(error.status === 422 ? "Please fix the highlighted fields." : error.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setErrors({});
    setFormError(null);
  }

  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex justify-end p-4">
        <ThemeToggle />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <span className="mb-3 grid size-11 place-items-center rounded-xl bg-indigo-600 text-white">
              <ClipboardCheck className="size-5" aria-hidden />
            </span>
            <h1 className="text-xl font-semibold">AI Evaluation Platform</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Compare, score and review AI-generated responses.
            </p>
          </div>
          <Card className="p-6">
            <div role="tablist" aria-label="Account" className="mb-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800">
              {(["login", "register"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => switchMode(m)}
                  className={
                    mode === m
                      ? "rounded-md bg-white py-1.5 font-medium shadow-sm dark:bg-slate-900"
                      : "rounded-md py-1.5 text-slate-600 dark:text-slate-400"
                  }
                >
                  {m === "login" ? "Sign in" : "Create account"}
                </button>
              ))}
            </div>
            <form onSubmit={onSubmit} noValidate className="space-y-4">
              {formError && <InlineAlert>{formError}</InlineAlert>}
              {mode === "register" && (
                <TextField label="Full name" autoComplete="name" value={values.full_name} onChange={set("full_name")} error={errors.full_name} />
              )}
              <TextField label="Email" type="email" autoComplete="email" value={values.email} onChange={set("email")} error={errors.email} />
              <TextField
                label="Password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={values.password}
                onChange={set("password")}
                error={errors.password}
                hint={mode === "register" ? "At least 10 characters, with a letter and a number." : undefined}
              />
              {mode === "register" && (
                <TextField label="Confirm password" type="password" autoComplete="new-password" value={values.confirm} onChange={set("confirm")} error={errors.confirm} />
              )}
              <Button type="submit" className="w-full" loading={submitting}>
                {mode === "login" ? "Sign in" : "Create account"}
              </Button>
              {mode === "register" && (
                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  New accounts are evaluators. An admin can grant reviewer access.
                </p>
              )}
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}

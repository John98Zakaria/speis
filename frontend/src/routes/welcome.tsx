import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { WelcomeStep } from "../data/device";
import { meQuery, useMe, useUpdateMe } from "../data/queries";
import { currentDevice, homeScreenMode, useInstall } from "../pwa/install";
import { CreateOrJoin, HomeScreen, Reminder } from "../welcome/steps";

const STEPS: readonly WelcomeStep[] = ["household", "home", "notify"];

export const Route = createFileRoute("/welcome")({
  validateSearch: (search: Record<string, unknown>): { step?: WelcomeStep } =>
    STEPS.includes(search.step as WelcomeStep) ? { step: search.step as WelcomeStep } : {},
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery(context.speis.data));
    if (!me) throw redirect({ to: "/login" });
  },
  component: Welcome,
});

/**
 * The first minutes: name or join a household, put Speis on the Home Screen, and pick when the
 * daily reminder arrives. Someone who joined through an invite link starts at the second step.
 */
function Welcome() {
  const me = useMe().data;
  const navigate = useNavigate();
  const updateMe = useUpdateMe();
  const search = Route.useSearch();
  const mode = homeScreenMode(currentDevice(), useInstall().canPrompt);
  const [first] = useState<WelcomeStep>(() => {
    const start = search.step ?? "household";
    return start === "home" && mode === "skip" ? "notify" : start;
  });
  const [step, setStep] = useState<WelcomeStep>(first);
  const steps: WelcomeStep[] = [
    ...(first === "household" ? (["household"] as const) : []),
    ...(first !== "notify" && (mode !== "skip" || step === "home") ? (["home"] as const) : []),
    "notify",
  ];
  const index = steps.indexOf(step);
  const next = () => setStep(steps[index + 1] ?? "notify");
  const progress = { step: index + 1, of: steps.length };

  const onboarded = me?.onboarded;
  useEffect(() => {
    if (step !== "household" && onboarded === false) void updateMe({ onboarded: true });
  }, [step, onboarded, updateMe]);

  if (!me) return null;
  if (step === "household") return <CreateOrJoin me={me} progress={progress} onDone={next} />;
  if (step === "home") return <HomeScreen mode={mode} progress={progress} onDone={next} />;
  return <Reminder me={me} progress={progress} onDone={() => void navigate({ to: "/" })} />;
}

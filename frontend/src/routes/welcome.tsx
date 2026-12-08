import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { WelcomeStep } from "../data/device";
import { meQuery, useMe } from "../data/queries";
import { currentDevice, homeScreenMode, useInstall } from "../pwa/install";
import { CreateOrJoin, HomeScreen, Reminder, Tour, type TourStep } from "../welcome/steps";

const STEPS: readonly WelcomeStep[] = [
  "household",
  "scan",
  "pdf",
  "mail",
  "photo",
  "home",
  "notify",
];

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
 * The first minutes: name or join a household, tour the ways food gets in, put Speis on the Home
 * Screen, and pick when the daily reminder arrives. Someone who joined through an invite link starts
 * at the second step.
 */
function Welcome() {
  const me = useMe().data;
  const navigate = useNavigate();
  const search = Route.useSearch();
  const mode = homeScreenMode(currentDevice(), useInstall().canPrompt);
  const offered = (step: WelcomeStep) => step !== "home" || mode !== "skip";
  const [from] = useState(() => STEPS.indexOf(search.step ?? "household"));
  const [step, setStep] = useState(() => STEPS.slice(from).find(offered) ?? "notify");
  const steps = STEPS.slice(from).filter((s) => s === step || offered(s));
  const index = steps.indexOf(step);
  const next = () => setStep(steps[index + 1] ?? "notify");
  const skipTour = () => setStep(steps.find((s, i) => i > index && !isTour(s)) ?? "notify");
  const progress = { step: index + 1, of: steps.length };

  if (!me) return null;
  if (step === "household") return <CreateOrJoin me={me} progress={progress} onDone={next} />;
  if (isTour(step)) {
    return <Tour step={step} progress={progress} onDone={next} onSkip={skipTour} />;
  }
  if (step === "home") return <HomeScreen mode={mode} progress={progress} onDone={next} />;
  return <Reminder me={me} progress={progress} onDone={() => void navigate({ to: "/" })} />;
}

function isTour(step: WelcomeStep): step is TourStep {
  return step === "scan" || step === "pdf" || step === "photo" || step === "mail";
}

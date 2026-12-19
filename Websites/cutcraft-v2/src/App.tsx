import { useCallback, useState } from "react";
import { HERO_CLIP_ID, works, type PlanId } from "./data/content";
import { useReducedMotion } from "./lib/hooks";
import { Background } from "./components/Background";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { Nav } from "./components/Nav";
import { Order } from "./components/Order";
import { Pricing } from "./components/Pricing";
import { Process } from "./components/Process";
import { Services } from "./components/Services";
import { VideoModal } from "./components/VideoModal";
import { Work } from "./components/Work";

export default function App() {
  const reduced = useReducedMotion();
  const [plan, setPlan] = useState<PlanId>("standard");
  const [focusTick, setFocusTick] = useState(0);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [heroOpen, setHeroOpen] = useState(false);

  // Preselect a plan, jump to the order form, then focus the next field.
  const selectPlan = useCallback(
    (p: PlanId) => {
      setPlan(p);
      setFocusTick((t) => t + 1);
      document.getElementById("order")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    },
    [reduced],
  );

  const heroClip = works.find((w) => w.id === HERO_CLIP_ID) ?? works[0];
  const closeHero = useCallback(() => setHeroOpen(false), []);

  return (
    <div className="relative isolate min-h-screen">
      <Background />
      <Nav onOrder={() => selectPlan("standard")} />
      <main>
        <Hero onOrder={() => selectPlan("standard")} onPlayHero={() => setHeroOpen(true)} />
        <Work playingId={playingId} setPlayingId={setPlayingId} />
        <Services onSelectPlan={selectPlan} />
        <Process onSelectPlan={selectPlan} />
        <Pricing onSelectPlan={selectPlan} />
        <Order plan={plan} onPlanChange={setPlan} focusTick={focusTick} />
      </main>
      <Footer />
      <VideoModal work={heroOpen ? heroClip : null} onClose={closeHero} />
    </div>
  );
}

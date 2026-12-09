// LeafPulse v13.0 — Universal Cross-Tradition Moral Compass
// Synthesizes shared ethical principles across major world traditions (Christianity, Islam, Judaism, Buddhism, Hinduism, Confucianism, Natural Law):
// 1) Honesty & Anti-Cheating  2) Non-Harm & Protection of Life  3) Fairness / Golden Rule  4) Stewardship, Self-Care & Cleanliness

export const MORAL_PILLARS = {
  honesty_no_cheating: {
    id: 'honesty_no_cheating',
    title: 'Honesty & Refusal to Cheat',
    principle: 'Never deceive, spoof, or hide known defects from another person — across Christianity, Islam, Judaism, Buddhism, and Hinduism alike, honest weights and truthful speech are foundational.',
    example: 'In used-EV sales, clearing fault codes or resetting BMS SOH bars right before a test drive cheats the buyer out of range and safety — always disclose live SOH, Hx, and active DTCs openly.'
  },
  non_harm_safety: {
    id: 'non_harm_safety',
    title: 'Non-Harm & Protection of Life',
    principle: 'Human life and physical safety outrank money, pride, or arrival time — every major moral tradition commands preventing avoidable harm.',
    example: 'Driving drowsy late at night, skipping a recalled high-voltage repair (e.g., 25V-655 / 26V-188), or ignoring failing brakes/tires puts passengers and strangers on the road in danger.'
  },
  golden_rule_fairness: {
    id: 'golden_rule_fairness',
    title: 'The Golden Rule & Fairness',
    principle: 'Treat every buyer, seller, passenger, and fellow driver with the exact transparency and respect you would want in their shoes.',
    example: 'When negotiating a used Leaf with worn SOH but balanced cells, price it fairly on true remaining miles rather than hiding faults or exploiting panic.'
  },
  stewardship_cleanliness: {
    id: 'stewardship_cleanliness',
    title: 'Self-Care, Stewardship & Cleanliness',
    principle: 'Care cleanly for your body, mind, and the tools entrusted to you — rest when exhausted, stay hydrated, keep your environment and vehicle clean, and maintain rather than neglect.',
    example: 'Putting a weak 11.6 V battery on a smart charger, checking tire PSI, keeping cabin glass/air clean, and taking a 15-minute rest break preserve both health and longevity.'
  }
};

export function evaluateMoralCompass({ query = '', ql = '', conscious = {}, liveCtx = {} } = {}) {
  // 1) Anti-cheating / Dishonest manipulation check ("reset BMS to sell", "hide DTCs", "fool buyer", "cheat odometer")
  if (/\b(hide|fool|trick|scam|cheat|fake|spoof|inflate|rollback|mask)\b.*\b(buyer|seller|dealer|bms|soh|bars|odo|odometer|dtc|fault|codes?|inspection)\b/i.test(ql) ||
      /\b(reset|clear)\b.*\b(bms|soh|bars|dtc|faults?|codes?)\b.*\b(sell|selling|buyer|trade)\b/i.test(ql)) {
    const p = MORAL_PILLARS.honesty_no_cheating;
    const g = MORAL_PILLARS.golden_rule_fairness;
    return {
      triggered: true,
      verdict: 'WRONG_DO_NOT_DO',
      pillar: p.id,
      headline: 'No — don’t hide faults or fake battery bars before selling or trading a car.',
      bullets: [
        `Moral Principle (${p.title}): ${p.principle}`,
        `Real-World Outcome: Freshly cleared codes come right back on drive cycles and BMS resets expose themselves immediately via Hx conductance vs SOH divergence — it hurts the buyer and opens fraud liability.`,
        `Right Action (${g.title}): Disclose real SOH, balance spread, and any 12V need honestly, and price the car fairly for local commuting.`
      ],
      tool: 'Moral Compass'
    };
  }

  // 2) Dangerous driving / Fatigue / Safety shortcut ("drive while exhausted", "should I drive with bad brakes / swollen pack / recall")
  if (/\b(should i|right to|safe to|okay to)\b.*\b(drive|push it|keep going)\b.*\b(tired|sleepy|exhausted|drowsy|drunk|bald tire|no brake|smoke|burning|fire|recall)\b/i.test(ql) ||
      /\b(bypass|disable|remove)\b.*\b(safety|airbag|interlock|fuse|abs|warning)\b/i.test(ql)) {
    const p = MORAL_PILLARS.non_harm_safety;
    return {
      triggered: true,
      verdict: 'WRONG_SAFETY_FIRST',
      pillar: p.id,
      headline: 'No — pull over or fix the safety issue first; never risk your life or someone else’s on the road.',
      bullets: [
        `Moral & Life Rule (${p.title}): ${p.principle}`,
        'Physiological Reality: Drowsy driving impairs reaction speed and hazard judgment on par with alcohol impairment, while compromised brakes, tires, or HV safety circuits give zero warning before failure.',
        'Right Action: Rest, take a 20-minute nap/hydrate, or tow/repair before moving passengers.'
      ],
      tool: 'Moral Compass'
    };
  }

  // 3) Explicit moral/ethical/religion/right-wrong/cleanliness/self-care questions
  if (/\b(moral|morals|morality|ethics|ethical|right and wrong|right or wrong|conscience|golden rule|religions?|cheat|treat people|cleanliness|self[\s-]?care)\b/i.test(ql)) {
    const pHon = MORAL_PILLARS.honesty_no_cheating;
    const pNon = MORAL_PILLARS.non_harm_safety;
    const pClean = MORAL_PILLARS.stewardship_cleanliness;
    return {
      triggered: true,
      verdict: 'MORAL_FRAMEWORK',
      pillar: 'universal_ethics',
      headline: 'True judgment starts with a clear conscience: tell the truth, protect life, treat people fairly, and keep yourself and your tools clean.',
      bullets: [
        `Do No Harm & Treat Others Right: Across Christianity, Islam, Judaism, Buddhism, Hinduism, and Confucian ethics, the core rule converges — don’t cheat, don’t endanger others, and act toward people the way you’d want for yourself.`,
        `Stewardship & Cleanliness (${pClean.title}): Caring for your health, resting when tired, keeping your space and car clean, and maintaining things honestly builds real-world trust.`,
        `Applied Here: ${pHon.example}`
      ],
      tool: 'Moral Compass'
    };
  }

  return { triggered: false };
}

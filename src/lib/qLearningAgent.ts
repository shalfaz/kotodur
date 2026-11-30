export type RLAction = "PROCEED" | "HOLD_5S" | "HOLD_10S" | "LEAPFROG_PASS";

export const RL_ACTIONS: ReadonlyArray<RLAction> = [
  "PROCEED",
  "HOLD_5S",
  "HOLD_10S",
  "LEAPFROG_PASS",
];

export interface RLStateInput {
  headwayFront: number;
  headwayBack: number;
  idealHeadway: number;
  upcomingQueue: number;
}

export interface RLTelemetry {
  epsilon: number;
  avgReward: number;
  lastReward: number;
  totalUpdates: number;
  exploredStates: number;
  totalStates: number;
  lastAction: RLAction;
}

/**
 * Lightweight browser-based Tabular Q-Learning Agent for real-time bus headway control.
 *
 * State discretization (3 x 3 x 3 = 27 states):
 *   - H_front bucket: 0 (bunching < 0.6*H*), 1 (balanced 0.6..1.35*H*), 2 (wide > 1.35*H*)
 *   - H_back  bucket: 0 (tight   < 0.6*H*), 1 (balanced 0.6..1.35*H*), 2 (wide > 1.35*H*)
 *   - Queue   bucket: 0 (low 0..4 pax),     1 (med 5..12 pax),          2 (high 13+ pax)
 *
 * Actions (4): PROCEED, HOLD_5S, HOLD_10S, LEAPFROG_PASS
 */
export class TabularQLearningAgent {
  private qTable: Map<string, number[]> = new Map();
  private visitedStates: Set<string> = new Set();
  private lastDecisionByBus: Map<string, { stateKey: string; actionIdx: number }> =
    new Map();

  public epsilon = 0.22;
  private readonly minEpsilon = 0.04;
  private readonly epsilonDecay = 0.996;
  private readonly learningRate = 0.18;
  private readonly discountFactor = 0.85;

  private totalUpdates = 0;
  private rewardHistory: number[] = [];
  private lastReward = 0;
  private lastAction: RLAction = "PROCEED";

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.qTable.clear();
    this.visitedStates.clear();
    this.lastDecisionByBus.clear();
    this.epsilon = 0.22;
    this.totalUpdates = 0;
    this.rewardHistory = [];
    this.lastReward = 0;
    this.lastAction = "PROCEED";
    this.warmStartQTable();
  }

  /**
   * Initializes the 27x4 Q-table with domain-informed priors so the RL agent
   * behaves intelligently immediately while continuing to adapt online via TD updates.
   */
  private warmStartQTable(): void {
    for (let hf = 0; hf < 3; hf++) {
      for (let hb = 0; hb < 3; hb++) {
        for (let q = 0; q < 3; q++) {
          const key = `${hf}_${hb}_${q}`;
          // [PROCEED, HOLD_5S, HOLD_10S, LEAPFROG_PASS]
          const scores = [0.1, -0.1, -0.3, -0.2];

          if (hf === 0 && hb === 2) {
            // Severely bunched behind leader, huge gap behind: strong hold
            scores[2] = 0.9; // HOLD_10S
            scores[1] = 0.6; // HOLD_5S
            scores[3] = 0.35; // LEAPFROG_PASS
            scores[0] = -0.4;
          } else if (hf === 0 && hb === 1) {
            // Bunched behind leader, normal behind: moderate hold or leapfrog
            scores[1] = 0.8; // HOLD_5S
            scores[3] = 0.55; // LEAPFROG_PASS
            scores[2] = 0.3;
          } else if (hf === 0 && hb === 0) {
            // Squeezed in a platoon: leapfrog pass to break cluster
            scores[3] = 0.85; // LEAPFROG_PASS
            scores[0] = 0.2;
          } else if (hf === 2) {
            // Large gap ahead (late bus): proceed immediately or leapfrog if queue is low
            scores[0] = q >= 1 ? 0.9 : 0.65;
            scores[3] = q === 0 ? 0.8 : 0.25;
            scores[1] = -0.7;
            scores[2] = -1.0;
          } else {
            // Balanced headway: proceed cleanly
            scores[0] = 0.85;
            scores[1] = -0.25;
            scores[2] = -0.6;
          }

          this.qTable.set(key, scores);
        }
      }
    }
  }

  public discretizeState(input: RLStateInput): string {
    const ideal = Math.max(1, input.idealHeadway);
    const ratioF = input.headwayFront / ideal;
    const ratioB = input.headwayBack / ideal;

    const hf = ratioF < 0.6 ? 0 : ratioF <= 1.35 ? 1 : 2;
    const hb = ratioB < 0.6 ? 0 : ratioB <= 1.35 ? 1 : 2;
    const q = input.upcomingQueue <= 4 ? 0 : input.upcomingQueue <= 12 ? 1 : 2;

    return `${hf}_${hb}_${q}`;
  }

  private getQValues(stateKey: string): number[] {
    let vals = this.qTable.get(stateKey);
    if (!vals) {
      vals = [0, 0, 0, 0];
      this.qTable.set(stateKey, vals);
    }
    return vals;
  }

  /**
   * Computes real-time step reward minimizing headway variance and passenger wait time,
   * updates the previous state-action Q-value for this bus, and selects the next action.
   */
  public stepDecision(
    busId: string,
    input: RLStateInput,
    headwayCv: number,
    avgWaitSeconds: number,
    transferBonus = 0
  ): RLAction {
    const stateKey = this.discretizeState(input);
    this.visitedStates.add(stateKey);

    // Compute normalized reward in roughly [-3, +2]
    const ideal = Math.max(1, input.idealHeadway);
    const gapErr = Math.abs(input.headwayFront - ideal) / ideal;
    const asymErr =
      Math.abs(input.headwayFront - input.headwayBack) / (ideal * 1.5);
    const cvPenalty = Math.min(2.0, headwayCv / 55);
    const waitPenalty = Math.min(1.5, avgWaitSeconds / 30);

    const reward =
      1.2 - gapErr * 0.9 - asymErr * 0.6 - cvPenalty * 0.5 - waitPenalty * 0.35 + transferBonus;

    // Online Q-Learning TD update for this bus's previous decision
    const prev = this.lastDecisionByBus.get(busId);
    if (prev) {
      const prevQs = this.getQValues(prev.stateKey);
      const nextQs = this.getQValues(stateKey);
      const maxNextQ = Math.max(...nextQs);
      const tdTarget = reward + this.discountFactor * maxNextQ;
      prevQs[prev.actionIdx] =
        prevQs[prev.actionIdx] +
        this.learningRate * (tdTarget - prevQs[prev.actionIdx]);

      this.totalUpdates += 1;
      this.lastReward = reward;
      this.rewardHistory.push(reward);
      if (this.rewardHistory.length > 40) {
        this.rewardHistory.shift();
      }
      this.epsilon = Math.max(
        this.minEpsilon,
        this.epsilon * this.epsilonDecay
      );
    }

    // Epsilon-greedy action selection
    const qVals = this.getQValues(stateKey);
    let actionIdx = 0;
    if (Math.random() < this.epsilon) {
      actionIdx = Math.floor(Math.random() * RL_ACTIONS.length);
    } else {
      let bestVal = -Infinity;
      for (let i = 0; i < qVals.length; i++) {
        if (qVals[i] > bestVal) {
          bestVal = qVals[i];
          actionIdx = i;
        }
      }
    }

    const action = RL_ACTIONS[actionIdx];
    this.lastAction = action;
    this.lastDecisionByBus.set(busId, { stateKey, actionIdx });
    return action;
  }

  public getTelemetry(): RLTelemetry {
    const avgReward =
      this.rewardHistory.length > 0
        ? this.rewardHistory.reduce((s, v) => s + v, 0) /
          this.rewardHistory.length
        : 0;
    return {
      epsilon: this.epsilon,
      avgReward,
      lastReward: this.lastReward,
      totalUpdates: this.totalUpdates,
      exploredStates: this.visitedStates.size,
      totalStates: 27,
      lastAction: this.lastAction,
    };
  }
}

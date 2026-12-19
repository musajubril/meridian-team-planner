import type { ApiProviderName } from "@/lib/types";
import { telemetry } from "@/server/telemetry";

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitOpenError extends Error {
  constructor(
    public readonly provider: ApiProviderName,
    public readonly retryAfterMs: number
  ) {
    super(
      `Circuit breaker is OPEN for ${provider}; retrying in ${Math.ceil(retryAfterMs / 1000)}s`
    );
    this.name = "CircuitOpenError";
  }
}

export class CircuitBreaker {
  private state: CircuitState = "CLOSED";
  private consecutiveFailures = 0;
  private openedAtMs = 0;

  constructor(
    private readonly provider: ApiProviderName,
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 30_000
  ) {}

  getState(): CircuitState {
    if (this.state === "OPEN" && Date.now() - this.openedAtMs >= this.cooldownMs) {
      this.state = "HALF_OPEN";
      telemetry.setCircuitState(this.provider, this.state, this.consecutiveFailures);
    }
    return this.state;
  }

  canExecute(): boolean {
    const current = this.getState();
    return current === "CLOSED" || current === "HALF_OPEN";
  }

  remainingCooldownMs(): number {
    if (this.state !== "OPEN") return 0;
    return Math.max(0, this.cooldownMs - (Date.now() - this.openedAtMs));
  }

  recordSuccess() {
    this.consecutiveFailures = 0;
    this.state = "CLOSED";
    this.openedAtMs = 0;
    telemetry.setCircuitState(this.provider, this.state, this.consecutiveFailures);
  }

  recordFailure() {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold || this.state === "HALF_OPEN") {
      this.state = "OPEN";
      this.openedAtMs = Date.now();
    }
    telemetry.setCircuitState(this.provider, this.state, this.consecutiveFailures);
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.canExecute()) {
      throw new CircuitOpenError(this.provider, this.remainingCooldownMs());
    }

    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure();
      throw err;
    }
  }
}

const globalForBreakers = globalThis as unknown as {
  __meridianCircuitBreakers?: Map<ApiProviderName, CircuitBreaker>;
};

const breakerMap =
  globalForBreakers.__meridianCircuitBreakers ?? new Map<ApiProviderName, CircuitBreaker>();

if (process.env.NODE_ENV !== "production") {
  globalForBreakers.__meridianCircuitBreakers = breakerMap;
}

export function getCircuitBreaker(provider: ApiProviderName): CircuitBreaker {
  let breaker = breakerMap.get(provider);
  if (!breaker) {
    breaker = new CircuitBreaker(provider, 3, 30_000);
    breakerMap.set(provider, breaker);
  }
  return breaker;
}

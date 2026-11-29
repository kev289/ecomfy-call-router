import { sweep } from "../services/call-router.service";

const SWEEP_MS = 500;

export function startSweeper() {
  const run = async () => {
    try {
      await sweep();
    } catch (error) {
      console.error("Barredor", error);
    }
    setTimeout(run, SWEEP_MS);
  };
  run();
}

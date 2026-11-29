import { execSync } from "node:child_process";

export default function migrate() {
  execSync("bunx prisma migrate deploy", { stdio: "inherit" });
}

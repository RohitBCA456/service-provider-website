import { Redis } from "ioredis";
import dotenv from "dotenv";

dotenv.config({ path: "./.env" });

// TLS stays on by default for hosted Redis. Set REDIS_TLS=false for a local server.
const redisClient = new Redis({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT) || 6379,
  ...(process.env.REDIS_TLS === "false" ? {} : { tls: {} }),
});

export { redisClient };

import { Redis } from "ioredis";
import dotenv from "dotenv";

dotenv.config({ path: "./.env" });

const redisClient = new Redis({
  host: process.env.REDIS_HOST,
  port: 6379,
  tls: {},
});

export { redisClient };

import { redisClient } from "../config/redis.config.js";

export const invalidateProviderCache = async () => {
  try {
    const keys = await redisClient.keys("geo:v2:providers:*");
    if (keys.length > 0) {
      await redisClient.del(keys);
      console.log(`Invalidated ${keys.length} provider cache keys.`);
    }
  } catch (error) {
    console.error("Failed to clear provider cache:", error);
  }
};

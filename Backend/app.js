import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import dotenv from "dotenv";
import customerRouter from "./Routers/Customer.Router.js";
import providerRouter from "./Routers/Provider.Router.js";
import bookingRouter from "./Routers/Booking.Router.js";
import authRouter from "./Routers/Auth.Router.js";
import http from "http";
import { initSocket } from "./utilities/Socket.utility.js";
import { redisClient } from "./config/redis.config.js";
import { connectDB } from "./Database/Db.js";

dotenv.config({ path: "./.env" });

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.set("trust proxy", 1);

app.use(
  cors({
    origin: process.env.ORIGIN || "http://localhost:5173",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

const server = http.createServer(app);

initSocket(server);

app.get("/health", (req, res) => {
  res.status(200).json({ message: "Server is healthy" });
});

app.use("/api/v1/customers", customerRouter);
app.use("/api/v1/providers", providerRouter);
app.use("/api/v1/booking", bookingRouter);
app.use("/api/v1/auth", authRouter);

app.use((err, req, res, next) => {
  const status = err.status || (err.name === "MulterError" ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({
    message: status === 500 ? "Internal server error" : err.message,
  });
});

app.on("error", (err) => {
  console.error(`App error: ${err.message}`);
});

redisClient.on("connect", () => {
  console.log("Connected to Redis successfully");
});

redisClient.on("error", (err) => {
  console.error("Redis Error:", err.message);
});

await connectDB();

export { app, server };

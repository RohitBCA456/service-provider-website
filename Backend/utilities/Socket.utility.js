import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import { Message } from "../Models/Message.Model.js";
import { redisClient } from "../config/redis.config.js";

let io;

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.ORIGIN || "http://localhost:5173",
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  // Identity comes from the login cookie, never from what the client sends.
  io.use((socket, next) => {
    try {
      const token = socket.handshake.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith("accessToken="))
        ?.slice("accessToken=".length);
      socket.userId = jwt.verify(token, process.env.JWT_SECRET).id;
      next();
    } catch {
      next(new Error("Authentication failed"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(socket.userId);

    socket.on("send-message", async ({ receiverId, message } = {}) => {
      try {
        const senderId = socket.userId;
        if (
          !isValidObjectId(receiverId) ||
          typeof message !== "string" ||
          !message.trim() ||
          message.length > 2000
        ) {
          return;
        }

        const participants = [senderId, receiverId].sort();
        const roomId = `${participants[0]}-${participants[1]}`;

        const newMessage = await Message.create({
          senderId,
          receiverId,
          message,
          roomId,
        });

        await redisClient.del(`chat:v2:${roomId}:latest`);

        socket.to(receiverId).emit("receive-message", {
          id: newMessage._id,
          senderId,
          message,
          createdAt: newMessage.createdAt,
        });
      } catch (error) {
        console.error("Error saving message:", error);
      }
    });

    socket.on("disconnect", () => {
      console.log("Socket disconnected:", socket.id);
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) throw new Error("Socket.io not initialized!");
  return io;
};

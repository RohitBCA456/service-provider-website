import { API_URL } from "./config.js";
import { io } from "socket.io-client";

export const socket = io(API_URL, { withCredentials: true, autoConnect: false });

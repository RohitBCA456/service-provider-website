import { app, server } from "./app.js";

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`Server & Socket.IO running on port ${PORT}`);
});

server.on("error", (err) => {
  console.error(`Server error: ${err.message}`);
});

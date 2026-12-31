FROM node:20-alpine

WORKDIR /app

# Install production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application source code
COPY . .

# Expose your backend port
EXPOSE 3000

# Start the Node.js application directly from source
CMD ["node", "server.js"]
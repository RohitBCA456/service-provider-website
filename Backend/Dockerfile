FROM node:20-alpine

WORKDIR /app

# Install production dependencies
COPY package*.json ./
RUN npm install --production

# Copy application source code
COPY . .

# Expose your backend port
EXPOSE 5000

# Start the Node.js application directly from source
CMD ["node", "app.js"]
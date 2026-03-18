FROM node:20-alpine

WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy source
COPY . .

# Create uploads directory (in-memory for demo, but keep for file handling)
RUN mkdir -p uploads

EXPOSE 3000

USER node

CMD ["node", "server.js"]

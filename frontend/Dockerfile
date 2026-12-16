FROM node:18-alpine

# Set the working directory inside the container
WORKDIR /app

# Copy package files and install dependencies
COPY package.json package-lock.json* ./
RUN npm install

# Copy the rest of the application code
COPY . .

# Expose the port used by Next.js dev server
EXPOSE 3000

# Default command to run the Next.js development server
CMD ["npm", "run", "dev"]

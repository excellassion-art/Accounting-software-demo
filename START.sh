#!/bin/bash
echo "Starting AI Accounting System..."
cd backend
if [ ! -d "node_modules" ]; then
  echo "Installing dependencies (first time only)..."
  npm install
fi
npm start

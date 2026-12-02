FROM node:22-alpine AS terminal_assets
WORKDIR /assets
RUN npm install --ignore-scripts --no-audit --no-fund @xterm/xterm@5.5.0 @xterm/addon-fit@0.10.0

FROM python:3.10-slim

WORKDIR /app
COPY --from=terminal_assets /assets/node_modules/@xterm/xterm/lib/xterm.js /opt/netpulse-terminal/xterm.js
COPY --from=terminal_assets /assets/node_modules/@xterm/xterm/css/xterm.css /opt/netpulse-terminal/xterm.css
COPY --from=terminal_assets /assets/node_modules/@xterm/addon-fit/lib/addon-fit.js /opt/netpulse-terminal/addon-fit.js

# Install dependensi sistem jika diperlukan
RUN apt-get update && apt-get install -y --no-install-recommends gcc libpq-dev && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

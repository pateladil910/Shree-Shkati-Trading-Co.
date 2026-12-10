# RETINA RICE — Production Deployment Guide & Monthly Running Cost

## 1. Prerequisites
- A Linux VPS (Ubuntu 24.04 LTS recommended, minimum 2 vCPU, 2–4 GB RAM, 40 GB SSD)
- Docker Engine & Docker Compose plugin (`docker compose version`)
- A registered domain name (e.g., `retinarice.com`) pointed to your VPS IP via DNS `A` record

## 2. First-Time Setup on Server
1. Copy the repository to `/opt/retina-rice`.
2. Create your `.env` file from the template (never commit `.env`):
   ```bash
   cp .env.example .env
   chmod 600 .env
   ```
3. Edit `.env`:
   - Set a strong `POSTGRES_PASSWORD` (e.g. `openssl rand -base64 24`).
   - Set `CORS_ORIGIN=https://your-domain.com`.
   - Fill in `BUSINESS_WHATSAPP_NUMBER`, `BUSINESS_ADDRESS_EN`, `BUSINESS_GST_NUMBER`, and `BUSINESS_HOURS_EN` once ready.
4. Build and start all 4 containers (`database`, `ai`, `backend`, `frontend`):
   ```bash
   docker compose up -d --build
   ```
5. Verify health:
   ```bash
   docker compose ps
   curl -fsS http://127.0.0.1:8080/api/health
   ```

## 3. HTTPS (SSL) with Caddy or Nginx + Certbot
Front port `80` / `443` with Caddy (automatic Let's Encrypt TLS) pointing to `127.0.0.1:8080`:
```caddyfile
your-domain.com {
    reverse_proxy 127.0.0.1:8080
}
```

## 4. Automated Daily PostgreSQL Backups
The `database` container includes `/usr/local/bin/retina-backup.sh` which writes compressed dumps + SHA-256 checksums to `./database/backups/` and retains 30 days of backups.

Add a daily cron job on the host (`crontab -e`) at 02:00 AM IST:
```cron
0 2 * * * docker exec retina-rice-db /usr/local/bin/retina-backup.sh >> /var/log/retina-backup.log 2>&1
```
Sync `./database/backups/` daily to off-site object storage (e.g. Cloudflare R2 / AWS S3 / Backblaze B2) for disaster recovery.

## 5. Estimated Monthly Running Cost (Production)
Actual billing depends on provider, traffic, and region. Typical Phase 1–4 estimates:

| Component | Recommended Option | Est. Monthly Cost (USD) | Est. Monthly Cost (INR approx.) |
|---|---|---|---|
| Cloud VPS (2 vCPU, 4 GB RAM, 40–80 GB SSD) | Hetzner / DigitalOcean / Lightsail | $6 – $24 / mo | ₹500 – ₹2,000 / mo |
| Domain Name (`.com` or `.in`, amortized monthly) | Cloudflare / Porkbun | ~$1 / mo | ₹80 – ₹100 / mo |
| SSL Certificates | Let's Encrypt (via Caddy/Certbot) | $0 | ₹0 |
| Off-site Daily DB Backups (10–20 GB) | Cloudflare R2 / Backblaze B2 | $0 – $1 / mo | ₹0 – ₹90 / mo |
| AI Chatbot Engine | Built-in Python Grounded Engine (default) | $0 | ₹0 |
| *Optional* External LLM API (e.g. OpenAI) | Pay-as-you-go if `LLM_API_KEY` set | $2 – $10 / mo | ₹170 – ₹850 / mo |
| **Total Baseline (Built-in AI)** | | **$7 – $26 / mo** | **₹580 – ₹2,190 / mo** |

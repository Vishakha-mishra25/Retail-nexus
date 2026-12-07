# Retail Nexus AI authentication setup

## Install
```powershell
pip install "python-jose[cryptography]" "email-validator"
```

## Configure backend `.env`
```env
AUTH_DB_PATH=data/retail_nexus_auth.db
AUTH_SECRET_KEY=REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_32_BYTES
AUTH_TOKEN_EXPIRE_MINUTES=60
AUTH_BOOTSTRAP_ADMIN_EMAIL=admin@yourcompany.com
AUTH_BOOTSTRAP_ADMIN_PASSWORD=USE_A_UNIQUE_PASSWORD_AT_LEAST_12_CHARACTERS
AUTH_BOOTSTRAP_ADMIN_NAME=Retail Nexus Administrator
```

Generate a secret:
```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

The initial admin is created automatically on first authentication-service use.
Existing users are not overwritten on subsequent starts. There is no public
registration endpoint. Create additional user provisioning as a separate,
admin-authorized feature before inviting other users.

## API
- `POST /api/v1/auth/login` JSON: `{"email":"...","password":"..."}`
- `GET /api/v1/auth/me` with `Authorization: Bearer <access_token>`
- `POST /api/v1/auth/logout` with `Authorization: Bearer <access_token>`

All existing business APIs now require a valid bearer token. `/health` and
`/api/v1/auth/login` remain public. Logout revokes the token's `jti` in SQLite;
clients must discard the access token after logout.

The auth database is separate from the existing approvals database. Back it
up and protect it like other operational data. Use HTTPS in deployed environments.
Set a strong `AUTH_SECRET_KEY`; the development default is not safe for deployment.

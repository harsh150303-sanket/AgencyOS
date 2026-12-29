const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const router = express.Router();

module.exports = (supabase, authenticateToken) => {
  router.get("/google-config", (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID || "";
    res.set("Cache-Control", "no-store");
    res.json({ success: true, enabled: Boolean(clientId), clientId: clientId || null });
  });

  router.post("/google", async (req, res) => {
    try {
      const credential = req.body?.credential;
      if (typeof credential !== "string" || credential.length < 100) {
        return res.status(400).json({ success:false, message:"Google credential is missing" });
      }
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) {
        return res.status(503).json({ success:false, message:"Google sign-in is not configured on the server yet" });
      }

      const verifyResponse = await fetch(
        "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential),
        { signal: AbortSignal.timeout(10000) }
      );
      const claims = await verifyResponse.json();
      if (!verifyResponse.ok || claims.aud !== clientId || claims.email_verified !== "true" || !claims.sub || !claims.email) {
        return res.status(401).json({ success:false, message:"Google account verification failed" });
      }

      const email = String(claims.email).toLowerCase().trim();
      const { data:user, error } = await supabase.from("users").select(`
        id, client_id, name, email, role, status,
        clients (id, client_code, company_name, display_name, website)
      `).eq("email", email).maybeSingle();

      if (error) throw error;
      if (!user) {
        return res.status(403).json({ success:false, message:"This Google account is not registered in AnalyticsSEO. Ask your administrator to create your portal account using this email." });
      }
      if (user.status !== "active") {
        return res.status(403).json({ success:false, message:"This account is inactive" });
      }

      const role = ["client_admin", "client_user"].includes(user.role) ? "client" : user.role;
      const clientIdForToken = role === "admin" ? null : user.client_id;
      if (role !== "admin" && !clientIdForToken) {
        return res.status(403).json({ success:false, message:"This account is not assigned to a client" });
      }

      const token = jwt.sign(
        { userId:user.id, clientId:clientIdForToken, role },
        process.env.JWT_SECRET,
        { expiresIn:"8h", algorithm:"HS256" }
      );

      return res.json({
        success:true,
        message:"Google sign-in successful",
        token,
        user:{ id:user.id, name:user.name || claims.name || email, email:user.email, role, client:user.clients || null }
      });
    } catch(error) {
      // Never log full fetch errors here: the tokeninfo URL can contain the submitted ID token.
      console.error("Google sign-in verification failed:", error?.name || "Error", error?.cause?.code || "");
      return res.status(502).json({ success:false, message:"The server could not verify your Google sign-in with Google. Please retry; if this continues, check the backend logs." });
    }
  });


  // Password reset requests use short-lived, single-use random tokens.
  // Only a SHA-256 hash of the token is stored in Supabase.
  const resetRateLimits = new Map();
  const resetAllowed = (key, limit, windowMs) => {
    const now = Date.now();
    const current = resetRateLimits.get(key);
    if (!current || now - current.startedAt > windowMs) {
      resetRateLimits.set(key, { startedAt: now, count: 1 });
      return true;
    }
    if (current.count >= limit) return false;
    current.count += 1;
    return true;
  };

  router.post("/password-reset/request", async (req, res) => {
    const genericMessage = "If an active account exists for that email, a password reset link will be sent shortly.";
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success:false, message:"Enter a valid email address." });
      }

      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
      if (!resetAllowed("ip:" + ip, 10, 15 * 60 * 1000) ||
          !resetAllowed("email:" + email, 3, 15 * 60 * 1000)) {
        return res.status(429).json({ success:false, message:"Too many reset requests. Please wait 15 minutes and try again." });
      }

      const { data:user, error } = await supabase.from("users")
        .select("id,email,status")
        .eq("email", email)
        .maybeSingle();
      if (error) throw error;
      if (!user || user.status !== "active") {
        return res.json({ success:true, message:genericMessage });
      }

      const token = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      const { error:insertError } = await supabase.from("password_reset_tokens").insert({
        user_id:user.id,
        token_hash:tokenHash,
        expires_at:expiresAt
      });
      if (insertError) throw insertError;

      const apiKey = process.env.RESEND_API_KEY;
      const from = process.env.PASSWORD_RESET_FROM;
      if (!apiKey || !from) {
        await supabase.from("password_reset_tokens").delete().eq("token_hash", tokenHash);
        console.error("Password reset email is not configured (RESEND_API_KEY/PASSWORD_RESET_FROM).");
        return res.status(503).json({ success:false, message:"Password reset email is not configured yet. Please contact the administrator." });
      }

      const frontendUrl = (process.env.FRONTEND_URL || "https://analyticsseo.netlify.app").replace(/\/$/, "");
      const resetUrl = frontendUrl + "/?reset_token=" + encodeURIComponent(token);
      const emailResponse = await fetch("https://api.resend.com/emails", {
        method:"POST",
        headers:{ "Authorization":"Bearer " + apiKey, "Content-Type":"application/json" },
        body:JSON.stringify({
          from,
          to:[user.email],
          subject:"Reset your AnalyticsSEO password",
          html:`<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033"><h2>Reset your AnalyticsSEO password</h2><p>We received a request to reset the password for your AnalyticsSEO account.</p><p><a href="${resetUrl}" style="display:inline-block;padding:12px 20px;background:#00B8B4;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Reset password</a></p><p>This link expires in 30 minutes and can only be used once.</p><p>If you did not request this, you can ignore this email.</p></div>`
        })
      });
      if (!emailResponse.ok) {
        const providerError = await emailResponse.text();
        console.error("Password reset email provider rejected the request:", emailResponse.status, providerError.slice(0, 500));
        await supabase.from("password_reset_tokens").delete().eq("token_hash", tokenHash);
        return res.status(502).json({ success:false, message:"We couldn't send the reset email. Please try again later or contact the administrator." });
      }

      return res.json({ success:true, message:genericMessage });
    } catch (error) {
      console.error("Password reset request failed:", error?.message || "Unknown error");
      return res.status(500).json({ success:false, message:"Unable to process the password reset request right now." });
    }
  });

  router.post("/password-reset/confirm", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const newPassword = String(req.body?.newPassword || "");
      if (!/^[a-f0-9]{64}$/i.test(token)) {
        return res.status(400).json({ success:false, message:"This reset link is invalid or expired. Request a new one." });
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({ success:false, message:"Password must be between 8 and 128 characters." });
      }

      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const { data:resetRecord, error:lookupError } = await supabase.from("password_reset_tokens")
        .select("id,user_id,expires_at,used_at")
        .eq("token_hash", tokenHash)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!resetRecord || resetRecord.used_at || new Date(resetRecord.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ success:false, message:"This reset link is invalid or expired. Request a new one." });
      }

      const passwordHash = await bcrypt.hash(newPassword, 12);
      const { data:claimed, error:claimError } = await supabase.from("password_reset_tokens")
        .update({ used_at:new Date().toISOString() })
        .eq("id", resetRecord.id)
        .is("used_at", null)
        .gt("expires_at", new Date().toISOString())
        .select("id")
        .maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) {
        return res.status(400).json({ success:false, message:"This reset link has already been used or expired. Request a new one." });
      }

      const { error:updateError } = await supabase.from("users")
        .update({ password_hash:passwordHash })
        .eq("id", resetRecord.user_id);
      if (updateError) throw updateError;

      // Invalidate any other outstanding reset links for this user.
      await supabase.from("password_reset_tokens")
        .update({ used_at:new Date().toISOString() })
        .eq("user_id", resetRecord.user_id)
        .is("used_at", null);

      return res.json({ success:true, message:"Your password has been reset. You can now sign in." });
    } catch (error) {
      console.error("Password reset confirmation failed:", error?.message || "Unknown error");
      return res.status(500).json({ success:false, message:"Unable to reset the password right now. Please request a new link." });
    }
  });

  router.post("/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) return res.status(400).json({ success:false, message:"Email and password are required" });

      const { data:user, error } = await supabase.from("users").select(`
        id, client_id, name, email, password_hash, role, status,
        clients (id, client_code, company_name, display_name, website)
      `).eq("email", email.toLowerCase().trim()).single();

      if (error || !user) return res.status(401).json({ success:false, message:"Invalid email or password" });
      if (user.status !== "active") return res.status(403).json({ success:false, message:"This account is inactive" });
      if (!user.password_hash) return res.status(401).json({ success:false, message:"Password has not been configured" });

      const passwordValid = await bcrypt.compare(password, user.password_hash);
      if (!passwordValid) return res.status(401).json({ success:false, message:"Invalid email or password" });

      const role = ["client_admin", "client_user"].includes(user.role) ? "client" : user.role;
      const clientId = role === "admin" ? null : user.client_id;

      if (role !== "admin" && !clientId) {
        return res.status(403).json({ success:false, message:"This account is not assigned to a client" });
      }

      const token = jwt.sign(
        { userId:user.id, clientId, role },
        process.env.JWT_SECRET,
        { expiresIn:"8h", algorithm:"HS256" }
      );

      res.json({
        success:true,
        message:"Login successful",
        token,
        user:{ id:user.id, name:user.name, email:user.email, role, client:user.clients || null }
      });
    } catch(error) {
      console.error("Login error:", error);
      res.status(500).json({ success:false, message:"Server error" });
    }
  });

  router.patch("/profile", authenticateToken, async (req, res) => {
    try {
      const { name, email } = req.body;
      if (!name || !email) return res.status(400).json({ success:false, message:"Name and email are required" });

      const normalizedEmail = email.toLowerCase().trim();
      const { data:existing } = await supabase.from("users").select("id").eq("email", normalizedEmail).neq("id", req.user.userId).maybeSingle();
      if (existing) return res.status(409).json({ success:false, message:"That email is already in use" });

      const { data:user, error } = await supabase.from("users").update({
        name: name.trim(),
        email: normalizedEmail
      }).eq("id", req.user.userId).select("id,name,email,role").single();

      if (error) throw error;
      res.json({ success:true, user });
    } catch(error) {
      console.error("Profile update error:", error);
      res.status(500).json({ success:false, message:"Unable to update profile" });
    }
  });

  router.post("/password", authenticateToken, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) return res.status(400).json({ success:false, message:"Current and new passwords are required" });
      if (newPassword.length < 8) return res.status(400).json({ success:false, message:"New password must be at least 8 characters" });

      const { data:user, error } = await supabase.from("users").select("password_hash").eq("id", req.user.userId).single();
      if (error || !user) return res.status(404).json({ success:false, message:"User not found" });

      const valid = await bcrypt.compare(currentPassword, user.password_hash || "");
      if (!valid) return res.status(401).json({ success:false, message:"Current password is incorrect" });

      const password_hash = await bcrypt.hash(newPassword, 12);
      const { error:updateError } = await supabase.from("users").update({ password_hash }).eq("id", req.user.userId);
      if (updateError) throw updateError;

      res.json({ success:true, message:"Password changed successfully" });
    } catch(error) {
      console.error("Password change error:", error);
      res.status(500).json({ success:false, message:"Unable to change password" });
    }
  });

  return router;
};
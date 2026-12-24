# Deployment Fixes for Vercel

## Issues Fixed

### 1. 404 Error on Direct Route Access
**Problem:** Accessing `/dashboard` directly returns 404 because Vercel doesn't know to serve `index.html` for client-side routes.

**Solution:** Created `vercel.json` with rewrites configuration that redirects all routes to `index.html`, allowing React Router to handle routing.

### 2. Missing Logo
**Problem:** Logo was in the root directory instead of the `public` folder, causing it not to be served correctly in production.

**Solution:** 
- Created `public` folder
- Moved `logo.svg` to `public/logo.svg`
- Vite automatically serves files from `public` folder at the root path

### 3. Content Security Policy (CSP) Error with 'eval'
**Problem:** Vercel's default CSP blocks `eval()` which some dependencies might use.

**Solution:** Added CSP headers in `vercel.json` that allow:
- `unsafe-eval` for JavaScript execution
- `unsafe-inline` for inline scripts and styles
- Connections to Supabase and Google Generative AI APIs

## Files Created/Modified

1. **vercel.json** - Vercel configuration for SPA routing and CSP headers
2. **public/logo.svg** - Logo moved to proper location
3. **public/_redirects** - Backup redirect rule for SPA routing

## Deployment Steps

1. Commit all changes:
```bash
git add vercel.json public/
git commit -m "Fix: Add Vercel SPA routing, CSP headers, and move logo to public folder"
git push
```

2. Vercel will automatically redeploy with the new configuration

## Testing

After deployment:
- ✅ Direct access to `/dashboard` should work
- ✅ Logo should display correctly
- ✅ No CSP errors in browser console
- ✅ All routes should work with browser refresh

## Notes

- The `vercel.json` rewrites ensure all routes serve `index.html`
- CSP headers allow necessary scripts while maintaining security
- Static assets in `public/` are served at the root path automatically

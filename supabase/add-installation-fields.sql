-- Add installation_time and installation_location columns to inventory table
ALTER TABLE public.inventory
ADD COLUMN IF NOT EXISTS installation_time TEXT DEFAULT '',
ADD COLUMN IF NOT EXISTS installation_location TEXT DEFAULT '';

-- Add comment to describe the columns
COMMENT ON COLUMN public.inventory.installation_time IS 'Time for the installation appointment (e.g., "10:00 AM", "14:30")';
COMMENT ON COLUMN public.inventory.installation_location IS 'Final location/address for the installation';

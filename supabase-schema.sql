-- Create inventory table
CREATE TABLE IF NOT EXISTS inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date TEXT NOT NULL,
  customer_number TEXT NOT NULL,
  product_name TEXT NOT NULL,
  tracking_number TEXT NOT NULL,
  location TEXT NOT NULL,
  cost_rmb DECIMAL(10, 2) NOT NULL DEFAULT 0,
  delivery_fee_rmb DECIMAL(10, 2) NOT NULL DEFAULT 0,
  order_status TEXT NOT NULL DEFAULT 'Ready Stock',
  payment_clear BOOLEAN NOT NULL DEFAULT false,
  remarks TEXT DEFAULT '',
  selling_price_rm DECIMAL(10, 2) NOT NULL DEFAULT 0,
  deposit_received DECIMAL(10, 2) NOT NULL DEFAULT 0,
  balance_rm DECIMAL(10, 2) NOT NULL DEFAULT 0,
  cost_rm DECIMAL(10, 2) NOT NULL DEFAULT 0,
  profit_rm DECIMAL(10, 2) NOT NULL DEFAULT 0,
  shipping_status TEXT DEFAULT 'Pending',
  installation_date TEXT DEFAULT '',
  installation_time TEXT DEFAULT '',
  installation_location TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create appointments table
CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_number TEXT NOT NULL,
  product_or_service TEXT NOT NULL,
  location TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Scheduled',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_inventory_date ON inventory(date);
CREATE INDEX IF NOT EXISTS idx_inventory_customer ON inventory(customer_number);
CREATE INDEX IF NOT EXISTS idx_inventory_status ON inventory(order_status);
CREATE INDEX IF NOT EXISTS idx_inventory_payment ON inventory(payment_clear);
CREATE INDEX IF NOT EXISTS idx_inventory_created_at ON inventory(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status);
CREATE INDEX IF NOT EXISTS idx_appointments_customer ON appointments(customer_number);

-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create triggers to automatically update updated_at
CREATE TRIGGER update_inventory_updated_at
  BEFORE UPDATE ON inventory
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_appointments_updated_at
  BEFORE UPDATE ON appointments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Enable Row Level Security (RLS)
ALTER TABLE inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;

-- Create policies for anonymous and authenticated users
-- Allow all operations for authenticated users
CREATE POLICY "Enable all operations for authenticated users on inventory" ON inventory
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Enable all operations for authenticated users on appointments" ON appointments
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Allow all operations for anonymous users (using anon key)
CREATE POLICY "Enable all operations for anonymous users on inventory" ON inventory
  FOR ALL
  TO anon
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Enable all operations for anonymous users on appointments" ON appointments
  FOR ALL
  TO anon
  USING (true)
  WITH CHECK (true);

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      inventory_new: {
        Row: {
          id: number
          purchase_date: string
          product_name: string
          tracking_number: string
          shipping_status: string | null
          inventory_status: string
          location: string
          quantity: number
          cost_rmb: number
          cost_rm: number
          delivery_fee_rmb: number
          cost_payment_clear: boolean
          remarks: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: number
          purchase_date: string
          product_name: string
          tracking_number?: string
          shipping_status?: string | null
          inventory_status?: string
          location?: string
          quantity?: number
          cost_rmb?: number
          cost_rm?: number
          delivery_fee_rmb?: number
          cost_payment_clear?: boolean
          remarks?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: number
          purchase_date?: string
          product_name?: string
          tracking_number?: string
          shipping_status?: string | null
          inventory_status?: string
          location?: string
          quantity?: number
          cost_rmb?: number
          cost_rm?: number
          delivery_fee_rmb?: number
          cost_payment_clear?: boolean
          remarks?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      orders: {
        Row: {
          id: number
          order_date: string
          customer_number: string
          customer_name: string | null
          car_model: string | null
          inventory_id: number
          total_cost_rm: number
          selling_price_rm: number
          deposit_received: number
          balance_rm: number
          profit_rm: number
          order_status: string
          payment_clear: boolean
          installation_time: string | null
          installation_location: string | null
          remarks: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: number
          order_date: string
          customer_number: string
          customer_name?: string | null
          car_model?: string | null
          inventory_id: number
          total_cost_rm?: number
          selling_price_rm?: number
          deposit_received?: number
          balance_rm?: number
          profit_rm?: number
          order_status?: string
          payment_clear?: boolean
          installation_time?: string | null
          installation_location?: string | null
          remarks?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: number
          order_date?: string
          customer_number?: string
          customer_name?: string | null
          car_model?: string | null
          inventory_id?: number
          total_cost_rm?: number
          selling_price_rm?: number
          deposit_received?: number
          balance_rm?: number
          profit_rm?: number
          order_status?: string
          payment_clear?: boolean
          installation_time?: string | null
          installation_location?: string | null
          remarks?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      favorite_products: {
        Row: {
          id: string
          product_name: string
          created_at: string
        }
        Insert: {
          id?: string
          product_name: string
          created_at?: string
        }
        Update: {
          id?: string
          product_name?: string
          created_at?: string
        }
      }
      staff_profiles: {
        Row: {
          id: string
          email: string
          full_name: string
          role: 'owner' | 'admin' | 'sales'
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          email: string
          full_name?: string
          role?: 'owner' | 'admin' | 'sales'
          is_active?: boolean
        }
        Update: {
          email?: string
          full_name?: string
          role?: 'owner' | 'admin' | 'sales'
          is_active?: boolean
        }
      }
      staff_account_events: {
        Row: {
          id: number
          staff_id: string
          actor_id: string | null
          event: string
          detail: Json
          created_at: string
        }
        Insert: {
          staff_id: string
          actor_id?: string | null
          event: string
          detail?: Json
        }
        Update: {
          detail?: Json
        }
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
  }
}

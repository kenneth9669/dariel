export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type StockMovementType =
  | "stock_in"
  | "stock_out"
  | "reservation_allocated"
  | "reservation_released"
  | "reversal_in"
  | "reversal_out"
  | "adjustment"
  | "damaged"
  | "expired"
  | "missing"
  | "lost";

export type StockLossType = "damaged" | "expired" | "missing" | "lost";

export type AllowedProductCategory = "Dispo" | "Battery" | "Pods";

export type ManualStockMovementType =
  | "stock_in"
  | "adjustment"
  | "damaged"
  | "missing";

export type StockReferenceType =
  | "purchase"
  | "sale_transaction"
  | "stock_loss"
  | "manual";

export type SalePaymentMethod = "cash" | "gcash" | "other" | "credit";

export type CashPaymentMethod = "cash" | "gcash" | "other";

export type SaleTransactionStatus = "confirmed" | "cancelled" | "reversed";

export type FulfillmentType = "walk_in" | "delivery" | "pickup";

export type FulfillmentStatus =
  | "To Deliver"
  | "Delivered"
  | "For Pickup"
  | "Picked Up";

export type FulfillmentOrderStatus =
  | "To Deliver"
  | "Delivered"
  | "For Pickup"
  | "Picked Up"
  | "Cancelled";

export type FulfillmentPaymentOption = "cash" | "utang";

export type CustomerPaymentKind = "initial_payment" | "utang_collection";

export type PurchaseStatus = "ordered" | "received" | "cancelled";

export type ActivityEntityType =
  | "product"
  | "category"
  | "inventory"
  | "person"
  | "purchase"
  | "sale_transaction"
  | "payment"
  | "fulfillment"
  | "target"
  | "settings";

/**
 * Strongly-typed Supabase schema definition through Milestone 4
 * (Auth/Settings + Catalog & Stock Ledger + Sales + Customers, Utang/Payments,
 *  Fulfillment, Suppliers & Purchases, and Business Performance).
 */
export interface Database {
  public: {
    Tables: {
      admin_profiles: {
        Row: {
          user_id: string;
          display_name: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          display_name?: string;
          created_at?: string;
        };
        Update: {
          display_name?: string;
        };
        Relationships: [];
      };
      app_settings: {
        Row: {
          singleton_key: boolean;
          business_name: string;
          currency_code: string;
          timezone: string;
          default_low_stock_threshold: number;
          updated_at: string;
        };
        Insert: {
          singleton_key?: boolean;
          business_name?: string;
          currency_code?: string;
          timezone?: string;
          default_low_stock_threshold?: number;
          updated_at?: string;
        };
        Update: {
          business_name?: string;
          currency_code?: string;
          timezone?: string;
          default_low_stock_threshold?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_categories: {
        Row: {
          id: string;
          name: string;
          sort_order: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          name?: string;
          sort_order?: number;
          is_active?: boolean;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          category_id: string | null;
          sku: string | null;
          name: string;
          brand: string | null;
          flavor_or_variant: string | null;
          nicotine_strength: string | null;
          selling_price: number;
          unit_cost: number | null;
          on_hand_qty: number;
          reserved_qty: number;
          available_qty: number;
          low_stock_threshold: number;
          notes: string | null;
          is_active: boolean;
          active_lugi_cycle_id?: number;
          active_lugi_qty?: number;
          active_lugi_amount?: number;
          active_lugi_reset_at?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          category_id?: string | null;
          sku?: string | null;
          name: string;
          brand?: string | null;
          flavor_or_variant?: string | null;
          nicotine_strength?: string | null;
          selling_price?: number;
          unit_cost?: number | null;
          on_hand_qty?: number;
          reserved_qty?: number;
          low_stock_threshold?: number;
          notes?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          category_id?: string | null;
          sku?: string | null;
          name?: string;
          brand?: string | null;
          flavor_or_variant?: string | null;
          nicotine_strength?: string | null;
          selling_price?: number;
          unit_cost?: number | null;
          low_stock_threshold?: number;
          notes?: string | null;
          is_active?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "product_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_movements: {
        Row: {
          id: string;
          product_id: string;
          movement_type: StockMovementType;
          on_hand_delta: number;
          reserved_delta: number;
          on_hand_after: number;
          reserved_after: number;
          unit_cost_snapshot: number | null;
          reference_type: StockReferenceType;
          reference_id: string | null;
          reason: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          movement_type: StockMovementType;
          on_hand_delta?: number;
          reserved_delta?: number;
          on_hand_after: number;
          reserved_after: number;
          unit_cost_snapshot?: number | null;
          reference_type: StockReferenceType;
          reference_id?: string | null;
          reason?: string | null;
          created_by: string;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "stock_movements_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      customers: {
        Row: {
          id: string;
          name: string;
          contact_number: string | null;
          address: string | null;
          notes: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      sales_transactions: {
        Row: {
          id: string;
          transaction_code: string;
          idempotency_key: string;
          transaction_date: string;
          status: SaleTransactionStatus;
          payment_method: SalePaymentMethod;
          total_revenue: number;
          total_cogs: number;
          gross_profit: number;
          gross_profit_margin: number;
          has_complete_cost: boolean;
          cash_received: number | null;
          change_given: number | null;
          item_count: number;
          total_quantity: number;
          items_summary: string;
          notes: string | null;
          customer_id: string | null;
          customer_name_snapshot: string | null;
          is_credit: boolean;
          amount_paid: number;
          due_date: string | null;
          fulfillment_type: FulfillmentType;
          fulfillment_status: FulfillmentStatus | null;
          delivery_address: string | null;
          fulfillment_notes: string | null;
          fulfilled_at: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "sales_transactions_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      sales_transaction_items: {
        Row: {
          id: string;
          transaction_id: string;
          product_id: string;
          product_name_snapshot: string;
          brand_snapshot: string | null;
          variant_snapshot: string | null;
          sku_snapshot: string | null;
          quantity: number;
          unit_selling_price: number;
          unit_cost_price: number;
          cost_recorded: boolean;
          line_revenue: number;
          line_cogs: number;
          line_gross_profit: number;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "sales_transaction_items_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "sales_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_transaction_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_payments: {
        Row: {
          id: string;
          payment_code: string;
          idempotency_key: string;
          transaction_id: string;
          customer_id: string;
          payment_kind: CustomerPaymentKind;
          amount: number;
          payment_method: CashPaymentMethod;
          paid_at: string;
          notes: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "customer_payments_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "sales_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_payments_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      suppliers: {
        Row: {
          id: string;
          name: string;
          contact_person: string | null;
          contact_number: string | null;
          address: string | null;
          notes: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      purchases: {
        Row: {
          id: string;
          purchase_code: string;
          idempotency_key: string;
          supplier_id: string | null;
          supplier_name_snapshot: string | null;
          status: PurchaseStatus;
          purchase_date: string;
          received_at: string | null;
          received_idempotency_key: string | null;
          total_cost: number;
          item_count: number;
          total_quantity: number;
          items_summary: string;
          notes: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "purchases_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_items: {
        Row: {
          id: string;
          purchase_id: string;
          product_id: string;
          product_name_snapshot: string;
          variant_snapshot: string | null;
          quantity: number;
          unit_cost: number;
          line_total: number;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "purchase_items_purchase_id_fkey";
            columns: ["purchase_id"];
            isOneToOne: false;
            referencedRelation: "purchases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      fulfillment_orders: {
        Row: {
          id: string;
          order_code: string;
          idempotency_key: string;
          customer_id: string | null;
          customer_name_snapshot: string;
          product_id: string;
          product_name_snapshot: string;
          variant_snapshot: string | null;
          quantity: number;
          unit_selling_price_snapshot: number;
          unit_cost_snapshot: number | null;
          estimated_total: number;
          fulfillment_type: "delivery" | "pickup";
          payment_option: FulfillmentPaymentOption;
          due_date: string | null;
          delivery_address: string | null;
          notes: string | null;
          status: FulfillmentOrderStatus;
          sale_transaction_id: string | null;
          fulfilled_at: string | null;
          cancelled_at: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stock_losses: {
        Row: {
          id: string;
          loss_code: string;
          idempotency_key: string;
          product_id: string;
          product_name_snapshot: string;
          variant_snapshot: string | null;
          loss_type: StockLossType;
          quantity: number;
          unit_cost_snapshot: number | null;
          cost_recorded: boolean;
          loss_amount: number;
          reason: string;
          stock_movement_id: string;
          loss_date: string;
          created_by: string;
          created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "stock_losses_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      activity_logs: {
        Row: {
          id: string;
          actor_id: string;
          entity_type: ActivityEntityType;
          entity_id: string | null;
          action: string;
          summary: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id: string;
          entity_type: ActivityEntityType;
          entity_id?: string | null;
          action: string;
          summary: string;
          metadata?: Json;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
    };
    Views: {
      v_inventory_reconciliation: {
        Row: {
          product_id: string;
          name: string;
          sku: string | null;
          on_hand_qty: number;
          reserved_qty: number;
          available_qty: number;
          ledger_on_hand_qty: number;
          ledger_reserved_qty: number;
          on_hand_drift: number;
          reserved_drift: number;
          is_reconciled: boolean;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      rpc_save_category: {
        Args: {
          p_category_id?: string | null;
          p_name: string;
          p_sort_order?: number;
          p_is_active?: boolean;
        };
        Returns: string;
      };
      rpc_save_product: {
        Args: {
          p_product_id?: string | null;
          p_category_id?: string | null;
          p_sku?: string | null;
          p_name: string;
          p_brand?: string | null;
          p_flavor_or_variant?: string | null;
          p_nicotine_strength?: string | null;
          p_selling_price: number;
          p_unit_cost?: number | null;
          p_low_stock_threshold: number;
          p_notes?: string | null;
          p_is_active?: boolean;
          p_initial_on_hand_qty?: number;
          p_initial_stock_reason?: string;
        };
        Returns: string;
      };
      rpc_adjust_inventory: {
        Args: {
          p_product_id: string;
          p_movement_type: ManualStockMovementType;
          p_on_hand_delta: number;
          p_reason: string;
          p_unit_cost?: number | null;
        };
        Returns: string;
      };
      rpc_create_sale_transaction: {
        Args: {
          p_idempotency_key: string;
          p_payment_method: SalePaymentMethod;
          p_items: Json;
          p_cash_received?: number | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      rpc_get_sales_dashboard_summary: {
        Args: {
          p_timezone?: string | null;
        };
        Returns: Json;
      };
      rpc_create_product_flavors: {
        Args: {
          p_name: string;
          p_category_name: AllowedProductCategory;
          p_flavors: Json;
          p_low_stock_threshold?: number;
        };
        Returns: Json;
      };
      rpc_save_customer: {
        Args: {
          p_customer_id?: string | null;
          p_name: string;
          p_contact_number?: string | null;
          p_address?: string | null;
          p_notes?: string | null;
          p_is_active?: boolean;
        };
        Returns: string;
      };
      rpc_create_sale_transaction_v2: {
        Args: {
          p_idempotency_key: string;
          p_payment_method: SalePaymentMethod;
          p_items: Json;
          p_cash_received?: number | null;
          p_notes?: string | null;
          p_customer_id?: string | null;
          p_is_credit?: boolean;
          p_initial_payment?: number | null;
          p_due_date?: string | null;
          p_fulfillment_type?: FulfillmentType;
          p_delivery_address?: string | null;
          p_fulfillment_notes?: string | null;
        };
        Returns: Json;
      };
      rpc_record_utang_payment: {
        Args: {
          p_idempotency_key: string;
          p_transaction_id: string;
          p_amount: number;
          p_payment_method: CashPaymentMethod;
          p_paid_at?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      rpc_update_fulfillment_status: {
        Args: {
          p_transaction_id: string;
          p_new_status: FulfillmentStatus;
          p_delivery_address?: string | null;
          p_fulfillment_notes?: string | null;
        };
        Returns: Json;
      };
      rpc_save_supplier: {
        Args: {
          p_supplier_id?: string | null;
          p_name: string;
          p_contact_person?: string | null;
          p_contact_number?: string | null;
          p_address?: string | null;
          p_notes?: string | null;
          p_is_active?: boolean;
        };
        Returns: string;
      };
      rpc_create_purchase: {
        Args: {
          p_idempotency_key: string;
          p_supplier_id?: string | null;
          p_items: Json;
          p_receive_immediately?: boolean;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      rpc_receive_purchase: {
        Args: {
          p_purchase_id: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      rpc_record_stock_loss: {
        Args: {
          p_idempotency_key: string;
          p_product_id: string;
          p_loss_type: StockLossType;
          p_quantity: number;
          p_reason: string;
          p_unit_cost?: number | null;
        };
        Returns: Json;
      };
      rpc_create_fulfillment_order: {
        Args: {
          p_idempotency_key: string;
          p_fulfillment_type: "delivery" | "pickup";
          p_payment_option: FulfillmentPaymentOption;
          p_product_id: string;
          p_quantity: number;
          p_customer_id?: string | null;
          p_customer_name?: string | null;
          p_due_date?: string | null;
          p_delivery_address?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      rpc_complete_fulfillment_order: {
        Args: {
          p_order_id: string;
          p_sale_idempotency_key: string;
        };
        Returns: Json;
      };
      rpc_cancel_fulfillment_order: {
        Args: {
          p_order_id: string;
        };
        Returns: Json;
      };
      rpc_delete_product: {
        Args: {
          p_product_id: string;
        };
        Returns: Json;
      };
      rpc_get_business_performance_summary: {
        Args: {
          p_timezone?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type AdminProfile =
  Database["public"]["Tables"]["admin_profiles"]["Row"];
export type AppSettings = Database["public"]["Tables"]["app_settings"]["Row"];
export type ProductCategory =
  Database["public"]["Tables"]["product_categories"]["Row"];
export type Product = Database["public"]["Tables"]["products"]["Row"];
export type StockMovement =
  Database["public"]["Tables"]["stock_movements"]["Row"];
export type Customer = Database["public"]["Tables"]["customers"]["Row"];
export type SaleTransaction =
  Database["public"]["Tables"]["sales_transactions"]["Row"];
export type SaleTransactionItem =
  Database["public"]["Tables"]["sales_transaction_items"]["Row"];
export type CustomerPayment =
  Database["public"]["Tables"]["customer_payments"]["Row"];
export type Supplier = Database["public"]["Tables"]["suppliers"]["Row"];
export type Purchase = Database["public"]["Tables"]["purchases"]["Row"];
export type PurchaseItem =
  Database["public"]["Tables"]["purchase_items"]["Row"];
export type StockLoss = Database["public"]["Tables"]["stock_losses"]["Row"];
export type FulfillmentOrder =
  Database["public"]["Tables"]["fulfillment_orders"]["Row"];
export type InventoryReconciliationRow =
  Database["public"]["Views"]["v_inventory_reconciliation"]["Row"];

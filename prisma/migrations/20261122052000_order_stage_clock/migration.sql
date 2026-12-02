ALTER TABLE "orders" ADD COLUMN "statusEnteredAt" TIMESTAMP(3);

CREATE FUNCTION "record_order_status_entered_at"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."statusEnteredAt" := NEW."createdAt";
  ELSIF NEW."status" IS DISTINCT FROM OLD."status" THEN
    NEW."statusEnteredAt" := clock_timestamp() AT TIME ZONE 'UTC';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "orders_record_status_entered_at"
BEFORE INSERT OR UPDATE OF "status" ON "orders"
FOR EACH ROW EXECUTE FUNCTION "record_order_status_entered_at"();

CREATE TABLE "role_permissions" (
	"role" text NOT NULL,
	"scope" text NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "role_permissions_pk" PRIMARY KEY("role", "scope")
);

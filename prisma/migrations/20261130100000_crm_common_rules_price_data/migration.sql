-- Quotes are identified by the CRM opportunity number; the customer is optional (older quotes keep theirs).
ALTER TABLE `quotes` DROP FOREIGN KEY `quotes_customer_id_fkey`;
ALTER TABLE `quotes` MODIFY `customer_id` INTEGER NULL, ADD COLUMN `crm_opportunity_no` VARCHAR(100) NULL;
ALTER TABLE `quotes` ADD CONSTRAINT `quotes_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX `quotes_crm_opportunity_no_idx` ON `quotes`(`crm_opportunity_no`);
ALTER TABLE `quote_messages` ADD COLUMN `feedback` VARCHAR(10) NULL;
ALTER TABLE `llm_settings` ADD COLUMN `self_learning` BOOLEAN NOT NULL DEFAULT true;

-- Price data: rows read from each price list in the background and checked against the PDF.
ALTER TABLE `product_documents`
  ADD COLUMN `price_status` ENUM('NOT_STARTED','PROCESSING','COMPLETED','FAILED') NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN `price_error` TEXT NULL,
  ADD COLUMN `price_rows` INTEGER NULL,
  ADD COLUMN `price_verified` INTEGER NULL,
  ADD COLUMN `price_unpriced` INTEGER NULL,
  ADD COLUMN `price_checked_at` DATETIME(3) NULL;
CREATE TABLE `price_records` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `document_id` INTEGER NOT NULL,
  `catalog_no` VARCHAR(160) NOT NULL,
  `description` TEXT NOT NULL,
  `list_price` DECIMAL(12, 2) NOT NULL,
  `other_prices` JSON NULL,
  `page_no` INTEGER NOT NULL,
  `status` VARCHAR(10) NOT NULL,
  `note` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `price_records_document_id_catalog_no_idx`(`document_id`, `catalog_no`),
  INDEX `price_records_document_id_status_idx`(`document_id`, `status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `price_records` ADD CONSTRAINT `price_records_document_id_fkey` FOREIGN KEY (`document_id`) REFERENCES `product_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- One common rule per brand, its versions, and what the chats taught.
CREATE TABLE `brand_common_rules` (
  `company_id` INTEGER NOT NULL,
  `content` LONGTEXT NOT NULL,
  `version` INTEGER NOT NULL DEFAULT 1,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`company_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `brand_rule_versions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `company_id` INTEGER NOT NULL,
  `version` INTEGER NOT NULL,
  `content` LONGTEXT NOT NULL,
  `note` VARCHAR(190) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `brand_rule_versions_company_id_version_key`(`company_id`, `version`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `rule_lessons` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `company_id` INTEGER NOT NULL,
  `topic` VARCHAR(120) NOT NULL DEFAULT '',
  `lesson` TEXT NOT NULL,
  `status` VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  `wrong_count` INTEGER NOT NULL DEFAULT 0,
  `correct_count` INTEGER NOT NULL DEFAULT 0,
  `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `rule_lessons_company_id_status_idx`(`company_id`, `status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `rule_feedback` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `company_id` INTEGER NOT NULL,
  `quote_id` INTEGER NULL,
  `lesson_id` INTEGER NULL,
  `verdict` VARCHAR(10) NOT NULL,
  `source` VARCHAR(10) NOT NULL,
  `detail` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `rule_feedback_company_id_created_at_idx`(`company_id`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `brand_common_rules` ADD CONSTRAINT `brand_common_rules_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `brand_rule_versions` ADD CONSTRAINT `brand_rule_versions_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `rule_lessons` ADD CONSTRAINT `rule_lessons_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `rule_feedback` ADD CONSTRAINT `rule_feedback_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `rule_feedback` ADD CONSTRAINT `rule_feedback_quote_id_fkey` FOREIGN KEY (`quote_id`) REFERENCES `quotes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `rule_feedback` ADD CONSTRAINT `rule_feedback_lesson_id_fkey` FOREIGN KEY (`lesson_id`) REFERENCES `rule_lessons`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Each brand's Common-ticked rules become its one common rule (the old rows stay as an archive).
SET SESSION group_concat_max_len = 16000000;
INSERT INTO `brand_common_rules` (`company_id`, `content`, `version`)
SELECT p.`company_id`,
  GROUP_CONCAT(CONCAT('## ', IF(TRIM(p.`name`) = '', CONCAT('Rule ', p.`id`), TRIM(p.`name`)), '\n', TRIM(p.`content`))
    ORDER BY COALESCE(g.`sort_order`, 9999), p.`id` SEPARATOR '\n\n'), 1
FROM `brand_prompts` p LEFT JOIN `brand_rule_groups` g ON g.`id` = p.`group_id`
WHERE p.`train` = true AND TRIM(p.`content`) <> '' GROUP BY p.`company_id`;
INSERT INTO `brand_rule_versions` (`company_id`, `version`, `content`, `note`)
SELECT `company_id`, 1, `content`, 'Joined from the brand''s separate rules' FROM `brand_common_rules`;

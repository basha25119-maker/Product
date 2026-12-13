-- DropForeignKey
ALTER TABLE `attendance` DROP FOREIGN KEY `attendance_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `wage_payments` DROP FOREIGN KEY `wage_payments_branchId_fkey`;

-- AlterTable
ALTER TABLE `attendance` MODIFY `branchId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `wage_payments` MODIFY `branchId` VARCHAR(191) NULL;

-- AddForeignKey
ALTER TABLE `wage_payments` ADD CONSTRAINT `wage_payments_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


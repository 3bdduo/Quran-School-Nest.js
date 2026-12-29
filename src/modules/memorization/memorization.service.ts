import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { MemorizationLog, Student, EduStudentRef } from "../../schemas";

import { CurrentUserPayload } from "../../common/decorators/current-user.decorator";
import { isISODate } from "../../common/validation.utils";

// حد إنجاز الحفظ اللي بيستحق تهنئة أوتوماتيكية (كل ما وصل الطالب لعدد أجزاء صحيح)
const MILESTONE_KEYWORDS = ["جزء", "أجزاء"];

@Injectable()
export class MemorizationService {
  constructor(
    @InjectModel(MemorizationLog.name) private readonly logModel: Model<MemorizationLog>,
    @InjectModel(Student.name) private readonly studentModel: Model<Student>,
    @InjectModel(EduStudentRef.name) private readonly eduStudentRefModel: Model<EduStudentRef>,

  ) {}

  private async assertAccess(user: CurrentUserPayload, studentId: string) {
    const student = await this.studentModel.findOne({ id: studentId }).lean();
    if (!student) throw new NotFoundException("الطالب غير موجود");

    if (user.role === "teacher") {
      const groupIds = (user as any).groupIds || [];
      const isRegular = groupIds.includes(student.group_id);
      let isEdu = false;
      if (user.eduGroupId) {
        const ref = await this.eduStudentRefModel.findOne({ edu_group_id: user.eduGroupId, student_id: studentId }).lean();
        if (ref) isEdu = true;
      }
      if (!isRegular && !isEdu) throw new ForbiddenException("ليس لديك صلاحية");
    }
    return student;
  }

  async findByStudent(user: CurrentUserPayload, studentId: string) {
    await this.assertAccess(user, studentId);
    return this.logModel.find({ student_id: studentId }).sort({ date: -1 }).lean();
  }

  async create(user: CurrentUserPayload, studentId: string, body: any) {
    await this.assertAccess(user, studentId);

    if (!isISODate(body?.date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");
    const addedAmount = typeof body?.addedAmount === "string" ? body.addedAmount.trim() : "";
    const totalAfter = typeof body?.totalAfter === "string" ? body.totalAfter.trim() : "";
    if (!addedAmount) throw new BadRequestException("addedAmount مطلوب");
    if (!totalAfter) throw new BadRequestException("totalAfter مطلوب");

    const id = uuidv4();
    await this.logModel.create({
      id, student_id: studentId, date: body.date, added_amount: addedAmount,
      total_after: totalAfter, teacher_note: body.teacherNote || null,
    });
    await this.studentModel.updateOne({ id: studentId }, { memorized_amount: totalAfter });

    return this.logModel.findOne({ id }).lean();
  }

  async update(user: CurrentUserPayload, studentId: string, entryId: string, body: any) {
    await this.assertAccess(user, studentId);
    const update: any = {};
    if (body.addedAmount) update.added_amount = body.addedAmount;
    if (body.totalAfter) update.total_after = body.totalAfter;
    if (body.teacherNote !== undefined) update.teacher_note = body.teacherNote;
    if (body.date) {
      if (!isISODate(body.date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");
      update.date = body.date;
    }
    if (Object.keys(update).length === 0) throw new NotFoundException("لا يوجد بيانات للتحديث");
    return this.logModel
      .findOneAndUpdate({ id: entryId, student_id: studentId }, update, { new: true, runValidators: true })
      .lean();
  }

  async remove(user: CurrentUserPayload, studentId: string, entryId: string) {
    await this.assertAccess(user, studentId);
    await this.logModel.deleteOne({ id: entryId, student_id: studentId });
  }
}

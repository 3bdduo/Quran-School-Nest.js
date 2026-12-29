import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { EduAttendanceRecord } from "../../schemas";
import { CurrentUserPayload } from "../../common/decorators/current-user.decorator";
import { ATTENDANCE_STATUSES, isISODate } from "../../common/validation.utils";

@Injectable()
export class EduAttendanceService {
  constructor(@InjectModel(EduAttendanceRecord.name) private readonly model: Model<EduAttendanceRecord>) {}

  async record(user: CurrentUserPayload, eduGroupId: string, date: string, records: { studentId: string; status: string }[]) {
    if (user.role === "teacher" && user.eduGroupId !== eduGroupId) throw new ForbiddenException("ليس لديك صلاحية");
    if (!eduGroupId) throw new BadRequestException("eduGroupId مطلوب");
    if (!isISODate(date)) throw new BadRequestException("date غير صالح — الصيغة المطلوبة YYYY-MM-DD");
    if (!Array.isArray(records) || records.length === 0) throw new BadRequestException("records مطلوبة");

    for (const rec of records) {
      if (!rec?.studentId) throw new BadRequestException("studentId مطلوب لكل طالب");
      if (!(ATTENDANCE_STATUSES as readonly string[]).includes(rec.status)) {
        throw new BadRequestException(`status غير صالح للطالب ${rec.studentId} — القيم المسموحة: حاضر، غائب، متأخر`);
      }
    }

    for (const rec of records) {
      await this.model.findOneAndUpdate(
        { edu_group_id: eduGroupId, student_id: rec.studentId, date },
        { edu_group_id: eduGroupId, student_id: rec.studentId, date, status: rec.status },
        { upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
    }
    return { message: "تم التسجيل" };
  }

  async find(user: CurrentUserPayload, eduGroupId: string, date?: string, studentId?: string) {
    if (user.role === "teacher" && user.eduGroupId !== eduGroupId) throw new ForbiddenException("ليس لديك صلاحية");
    const filter: any = { edu_group_id: eduGroupId };
    if (date) filter.date = date;
    if (studentId) filter.student_id = studentId;
    return this.model.find(filter, { student_id: 1, date: 1, status: 1, _id: 0 }).sort({ date: -1 }).lean();
  }
}

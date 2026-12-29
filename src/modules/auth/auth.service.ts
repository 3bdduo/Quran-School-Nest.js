import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { JwtService } from "@nestjs/jwt";
import { Model } from "mongoose";
import * as bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { Settings, Teacher, Group, Student, EduGroup } from "../../schemas";
import { LoginDto } from "./dto/login.dto";

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(Settings.name) private readonly settingsModel: Model<Settings>,
    @InjectModel(Teacher.name) private readonly teacherModel: Model<Teacher>,
    @InjectModel(Group.name) private readonly groupModel: Model<Group>,
    @InjectModel(Student.name) private readonly studentModel: Model<Student>,
    @InjectModel(EduGroup.name) private readonly eduGroupModel: Model<EduGroup>,
    private readonly jwtService: JwtService,
  ) {}

  async login(dto: LoginDto) {
    const { role, username, password } = dto;
    let user: any = null;
    let teacherId: string | null = null;
    let groupIds: string[] = [];
    let eduGroupId: string | null = null;

    if (role === "admin") {
      const settings = await this.settingsModel.findById(1).lean();
      if (!settings || username !== "Admin" || !settings.admin_password) {
        throw new UnauthorizedException("اسم المستخدم أو كلمة المرور غير صحيحة");
      }
      if (!password) throw new BadRequestException("كلمة المرور مطلوبة");
      const valid = await bcrypt.compare(password, settings.admin_password);
      if (!valid) throw new UnauthorizedException("اسم المستخدم أو كلمة المرور غير صحيحة");
      user = { role: "admin", username: "Admin" };

    } else if (role === "teacher") {
      // تسجيل دخول المعلم: نبحث في Teacher entity أولاً
      let teacher = await this.teacherModel.findOne({ username }).lean();
      if (!password) throw new BadRequestException("كلمة المرور مطلوبة");

      let teacherType: "group" | "edu" | "other" | null = null;

      if (teacher) {
        const valid = await bcrypt.compare(password, teacher.password);
        if (!valid) throw new UnauthorizedException("اسم المستخدم أو كلمة المرور غير صحيحة");

        teacherId = teacher.id;

        // فحص هل المعلم تربوي
        const eduGroup = await this.eduGroupModel.findOne({
          $or: [{ teacher_username: teacher.username }, { teacher_id: teacher.id }],
        }).lean();

        if (teacher.teacher_type === "edu" || eduGroup) {
          // معلم تربوي فقط — ليس لديه حلقات قرآن ولن تظهر له أي صلاحية تخص الحلقات
          teacherType = "edu";
          eduGroupId = eduGroup ? eduGroup.id : null;
          groupIds = [];
        } else {
          // معلم حلقة أو معلم عادي — ليس لديه صلاحيات التربوي
          teacherType = (teacher.teacher_type as any) || "group";
          eduGroupId = null; // نمنع أي وصول للتربوي

          // جلب حلقات المعلم
          let teacherGroups = await this.groupModel.find({ teacher_id: teacherId }).lean();
          if (teacher.teacher_type === "group" && teacherGroups.length === 0) {
            const firstName = (teacher.full_name || "").trim().split(/\s+/)[0] || "المعلم";
            // إنشاء الحلقة بشكل ذري: id ثابت للمعلم + upsert، فلو دخل مرتين في نفس اللحظة
            // مش هيتعمل أكتر من حلقة واحدة، وما فيش أي drop index هنا
            const autoGroupId = `auto-group-${teacherId}`;
            let newG: any = null;
            try {
              newG = await this.groupModel
                .findOneAndUpdate(
                  { id: autoGroupId },
                  { $setOnInsert: { id: autoGroupId, name: `حلقة أ. ${firstName}`, teacher_id: teacherId } },
                  { upsert: true, new: true, setDefaultsOnInsert: true },
                )
                .lean();
            } catch (err: any) {
              if (err?.code === 11000) {
                newG = await this.groupModel.findOne({ id: autoGroupId }).lean();
              } else {
                newG = null;
              }
            }
            teacherGroups = newG ? [newG] : await this.groupModel.find({ teacher_id: teacherId }).lean();
          }
          groupIds = teacherGroups.map((g) => g.id);
        }

        user = { role: "teacher", username: teacher.username, teacherId, teacherType, eduGroupId };
      } else {
        // فحص ما إذا كان معلماً تربوياً مسجلاً في جدول EduGroup مباشرة
        const eduGroup = await this.eduGroupModel.findOne({ teacher_username: username }).lean();
        if (!eduGroup) throw new UnauthorizedException("اسم المستخدم أو كلمة المرور غير صحيحة");

        const valid = await bcrypt.compare(password, eduGroup.teacher_password);
        if (!valid) throw new UnauthorizedException("اسم المستخدم أو كلمة المرور غير صحيحة");

        teacherType = "edu";
        eduGroupId = eduGroup.id;
        user = {
          role: "teacher",
          username: eduGroup.teacher_username,
          teacherId: eduGroup.teacher_id || null,
          teacherType: "edu",
          eduGroupId,
        };
      }

    } else if (role === "student") {
      const student = await this.studentModel.findOne({ national_id: username }).lean();
      if (!student) throw new UnauthorizedException("الرقم القومي غير موجود");
      user = { role: "student", username: student.national_id, studentId: student.id };
    } else {
      throw new BadRequestException("role غير صالح");
    }

    const payload = {
      ...user,
      groupIds: groupIds.length ? groupIds : undefined,
      eduGroupId: eduGroupId || undefined,
      teacherType: user.teacherType || undefined,
    };
    const token = this.jwtService.sign(payload);

    return {
      token,
      user: {
        role: user.role,
        username: user.username,
        teacherId: user.teacherId || null,
        teacherType: user.teacherType || null,
        groupIds: groupIds.length ? groupIds : undefined,
        eduGroupId: eduGroupId || null,
        studentId: user.studentId || null,
      },
    };
  }

  me(user: any) {
    const { role, username, teacherId, teacherType, groupIds, eduGroupId, studentId } = user;
    return { role, username, teacherId, teacherType: teacherType || null, groupIds, eduGroupId: eduGroupId || null, studentId };
  }
}


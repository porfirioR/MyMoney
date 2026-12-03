import { Injectable } from '@angular/core';
import { addDoc, collection, CollectionReference, deleteDoc, doc, DocumentReference, Firestore, orderBy, Query, query, setDoc, where } from '@angular/fire/firestore';
import { serverData } from './server-data.helper';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { CollectionType } from '../enums/collection-type.enum';
import { ResourceType } from '../enums/resource-type.enum';
import { CategoryModel } from '../models/category.model';
import { UserService } from './user.service';

@Injectable({
  providedIn: 'root'
})
export class CategoryService {
  private categories: CollectionType = CollectionType.Categories
  private email!: string

  constructor(private readonly firestore: Firestore, private readonly router: Router, private readonly userService: UserService) { }

  public getAll = (): Observable<CategoryModel[]> => {
    this.email = this.userService.getUserEmail()
    if (!this.email) {
      this.router.navigate([''])
    }
    const ref = query(this.getReference(), where('owner', 'in', [ ResourceType.ownerSystem, this.email ]), orderBy('type'))
    return serverData<CategoryModel>(ref as Query<CategoryModel>, { idField: 'id' })
  }

  public delete = (id: string): Promise<void> => {
    const ref = doc(this.firestore, `${this.categories}/${id}`)
    return deleteDoc(ref)
  }

  public create = async (model: CategoryModel): Promise<DocumentReference> => {
    model.owner = this.email
    return await addDoc(this.getReference(), model)
  }

  public update = (model: CategoryModel): Promise<void> => {
    const { id, ...data } = model
    const ref = doc(this.firestore, `${this.categories}/${id}`)
    return setDoc(ref, data)
  }

  private getReference = (): CollectionReference => {
    return collection(this.firestore, this.categories)
  }

}
